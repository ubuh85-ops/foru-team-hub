import {unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {Router} from 'express';
import {Prisma,PrismaClient} from '@prisma/client';
import {z} from 'zod';
import {actor} from './auth.js';
import {asyncRoute,ensure} from './errors.js';
import {activityScope,canDelete,eligiblePic,scoped,owner} from './permissions.js';
import {jsonValue,log} from './activities.js';
import {id,normalize} from './validation.js';
import type {Actor,Db} from './types.js';

const kinds=z.enum(['activity','request','template']);
const version=z.object({version:z.number().int().positive()});
const route=z.object({kind:kinds,id});
const templateScope=(u:Actor)=>({workspace:u.workspace,outlets:{some:{outletId:{in:u.outletIds}}}});
const managesTemplate=(u:Actor,t:{creatorId:string;outlets:{outletId:string}[]})=>u.role==='OWNER'||t.creatorId===u.id||u.role==='LEADER'&&t.outlets.every(o=>u.outletIds.includes(o.outletId));
async function audit(tx:Db,u:Actor,targetId:string,action:string,message:string,before:unknown,after:unknown){await tx.adminLog.create({data:{workspace:u.workspace,actorId:u.id,targetId,action,message,previousValue:jsonValue(before),newValue:jsonValue(after)}});}
async function activeOutlet(tx:Db,u:Actor,outletId:string){ensure(await tx.outlet.count({where:{id:outletId,workspace:u.workspace,active:true}}),409,'Aktifkan outlet sebelum memulihkan item ini.');}

export const trashQuery=z.object({kind:kinds.optional(),q:z.string().trim().max(100).default(''),outletId:id.optional(),page:z.coerce.number().int().min(1).max(100).default(1)});
export async function listTrash(db:PrismaClient,u:Actor,q:z.infer<typeof trashQuery>){
  const pageSize=20,take=q.page*pageSize;
  if(q.outletId)ensure(u.outletIds.includes(q.outletId),403,'Outlet di luar akses Anda.');
  const allowed={...scoped(u),...(q.outletId?{outletId:q.outletId}:{})},deletedAt={not:null},search=q.q?{contains:q.q,mode:'insensitive' as const}:undefined;
  const aw:Prisma.ActivityWhereInput={...activityScope(u),...(q.outletId?{outletId:q.outletId}:{}),deletedAt,...(u.role==='STAFF'?{createdById:u.id}:{}),...(search?{title:search}:{})};
  const rw:Prisma.StockRequestWhereInput={...allowed,deletedAt,...(u.role==='STAFF'?{requesterId:u.id}:{}),...(search?{itemName:search}:{})};
  const tw:Prisma.ChecklistTemplateWhereInput={...templateScope(u),deletedAt,...(search?{title:search}:{}),...(q.outletId?{outlets:{some:{outletId:q.outletId}}}:{})};
  if(u.role==='STAFF')tw.creatorId=u.id;
  if(u.role==='LEADER')tw.OR=[{creatorId:u.id},{outlets:{every:{outletId:{in:u.outletIds}}}}];
  const [ac,rc,tc,activities,requests,templates]=await Promise.all([
   !q.kind||q.kind==='activity'?db.activity.count({where:aw}):0,!q.kind||q.kind==='request'?db.stockRequest.count({where:rw}):0,!q.kind||q.kind==='template'?db.checklistTemplate.count({where:tw}):0,
   !q.kind||q.kind==='activity'?db.activity.findMany({where:aw,include:{outlet:{select:{name:true}}},orderBy:[{deletedAt:'desc'},{id:'asc'}],take}):[],
   !q.kind||q.kind==='request'?db.stockRequest.findMany({where:rw,include:{outlet:{select:{name:true}}},orderBy:[{deletedAt:'desc'},{id:'asc'}],take}):[],
   !q.kind||q.kind==='template'?db.checklistTemplate.findMany({where:tw,include:{outlets:{include:{outlet:{select:{name:true}}}}},orderBy:[{deletedAt:'desc'},{id:'asc'}],take}):[]
  ]);
  const total=ac+rc+tc,data=[...activities.map(a=>({id:a.id,kind:'activity',title:a.title,type:a.type,status:a.status,version:a.version,deletedAt:a.deletedAt,outlets:[a.outlet?.name||'Umum']})),...requests.map(a=>({id:a.id,kind:'request',title:a.itemName,type:'STOCK_REQUEST',status:a.status,version:a.version,deletedAt:a.deletedAt,outlets:[a.outlet.name]})),...templates.map(a=>({id:a.id,kind:'template',title:a.title,type:'TEMPLATE',status:'TEMPLATE',version:a.version,deletedAt:a.deletedAt,outlets:a.outlets.map(o=>o.outlet.name)}))].sort((a,b)=>b.deletedAt!.getTime()-a.deletedAt!.getTime()||a.id.localeCompare(b.id)).slice((q.page-1)*pageSize,take);
  return {data,meta:{total,page:q.page,pageSize,pages:Math.max(1,Math.ceil(total/pageSize))}};
 }

 export async function changeTrash(db:PrismaClient,u:Actor,kind:z.infer<typeof kinds>,itemId:string,v:number,restore:boolean,taskOnly=false){
  await db.$transaction(async tx=>{
   const table={activity:'Activity',request:'StockRequest',template:'ChecklistTemplate'}[kind];
   await tx.$queryRawUnsafe('SELECT id FROM "'+table+'" WHERE id=$1 FOR UPDATE',itemId);
   const when=restore?null:new Date(),action=restore?'RESTORED':'DELETED';
   if(kind==='activity'){
    const a=await tx.activity.findFirst({where:{id:itemId,...activityScope(u),...(taskOnly?{type:'TASK' as const}:{})},include:{purchase:true,members:true}});ensure(a,404,'Item tidak ditemukan atau di luar akses Anda.');ensure(canDelete(u,a),403,'Hanya pembuat item, Leader atau Owner yang dapat menghapus atau memulihkan.');ensure(a.version===v,409,'Item sudah berubah. Muat ulang sebelum mencoba lagi.','VERSION_CONFLICT');ensure(restore?!!a.deletedAt:!a.deletedAt,409,restore?'Item sudah dipulihkan.':'Item sudah berada di tempat sampah.');
    let activeDuplicateKey:string|null=null,activeSourceStockId:string|null=null;
    if(restore&&a.status!=='DONE'&&!a.archivedAt){
     if(a.outletId)await activeOutlet(tx,u,a.outletId);if(a.picId)await eligiblePic(tx,u.workspace,a.outletId,a.picId);for(const m of a.members)await eligiblePic(tx,u.workspace,a.outletId,m.userId);
     if(a.type==='PURCHASE_REQUEST'){
      if(!a.allowDuplicate){activeDuplicateKey=[u.workspace,a.outletId,normalize(a.title)].join('|');ensure(!await tx.activity.count({where:{activeDuplicateKey}}),409,'Ada pembelian aktif serupa. Selesaikan atau hapus duplikat sebelum memulihkan.');}
      if(a.purchase?.sourceStockAlertId){activeSourceStockId=a.purchase.sourceStockAlertId;ensure(await tx.activity.count({where:{id:activeSourceStockId,workspace:u.workspace,outletId:a.outletId,type:'STOCK_ALERT',status:{not:'DONE'},archivedAt:null,deletedAt:null}}),409,'Pulihkan sumber laporan stok aktif terlebih dahulu.');ensure(!await tx.purchaseRequestDetail.count({where:{activeSourceStockId}}),409,'Sumber stok sudah mempunyai pembelian aktif.');}
     }
    }
    await tx.activity.update({where:{id:a.id},data:{deletedAt:when,activeDuplicateKey,version:{increment:1}}});
    if(a.purchase)await tx.purchaseRequestDetail.update({where:{activityId:a.id},data:{activeSourceStockId}});
    await log(tx,u,a.id,action,restore?'Memulihkan aktivitas dari tempat sampah.':'Memindahkan aktivitas ke tempat sampah.',{deletedAt:a.deletedAt},{deletedAt:when});
   }else if(kind==='request'){
    const a=await tx.stockRequest.findFirst({where:{id:itemId,...scoped(u)}});ensure(a,404,'Permintaan tidak ditemukan atau di luar akses Anda.');ensure(canDelete(u,{...a,createdById:a.requesterId}),403,'Hanya pembuat permintaan, Leader atau Owner yang dapat menghapus atau memulihkan.');ensure(a.version===v,409,'Permintaan sudah berubah. Muat ulang sebelum mencoba lagi.','VERSION_CONFLICT');ensure(restore?!!a.deletedAt:!a.deletedAt,409,restore?'Permintaan sudah dipulihkan.':'Permintaan sudah berada di tempat sampah.');
    if(restore&&a.status!=='CLOSED'){await activeOutlet(tx,u,a.outletId);await eligiblePic(tx,u.workspace,a.outletId,a.requesterId);if(a.fulfillmentPicId)await eligiblePic(tx,u.workspace,a.outletId,a.fulfillmentPicId);}
    await tx.stockRequest.update({where:{id:a.id},data:{deletedAt:when,version:{increment:1}}});
    await tx.stockRequestLog.create({data:{requestId:a.id,actorId:u.id,actorName:u.name,action,message:restore?'Permintaan dipulihkan dari tempat sampah.':'Permintaan dipindahkan ke tempat sampah.',detail:jsonValue({before:a.deletedAt,after:when})}});
   }else{
    const a=await tx.checklistTemplate.findFirst({where:{id:itemId,...templateScope(u)},include:{outlets:true}});ensure(a,404,'Template tidak ditemukan atau di luar akses Anda.');ensure(managesTemplate(u,a),403,'Anda tidak dapat menghapus atau memulihkan template ini.');ensure(a.version===v,409,'Template sudah berubah. Muat ulang sebelum mencoba lagi.','VERSION_CONFLICT');ensure(restore?!!a.deletedAt:!a.deletedAt,409,restore?'Template sudah dipulihkan.':'Template sudah berada di tempat sampah.');
    await tx.checklistTemplate.update({where:{id:a.id},data:{deletedAt:when,version:{increment:1}}});
   }
   await audit(tx,u,itemId,kind.toUpperCase()+'_'+action,(restore?'Memulihkan':'Menghapus')+' item '+kind+' melalui tempat sampah.',{deleted:restore},{deleted:!restore});
  });
 }
const filePrefix='purge-attachment:';
export async function cleanPurgeFiles(db:PrismaClient,dataDir:string,keys?:string[]){
 const rows=await db.appConfig.findMany({where:{key:keys?{in:keys}:{startsWith:filePrefix}},orderBy:{updatedAt:'asc'},take:100});
 for(const row of rows){
  const name=row.key.slice(filePrefix.length);
  if(!/^[a-zA-Z0-9-]+$/.test(name))continue;
  try{await unlink(join(dataDir,'attachments',name));}
  catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT'){console.error('FORU attachment cleanup pending');continue;}}
  await db.appConfig.deleteMany({where:{key:row.key}});
 }
}
export const purgeInput=z.strictObject({kind:kinds,id,version:z.number().int().positive(),confirm:z.literal(true)});
export async function purgeItem(db:PrismaClient,u:Actor,input:z.infer<typeof purgeInput>,dataDir:string){
 owner(u);
 const {kind,id:itemId,version:expected}=purgeInput.parse(input);
 const keys=await db.$transaction(async tx=>{
  const table={activity:'Activity',request:'StockRequest',template:'ChecklistTemplate'}[kind];
  await tx.$queryRawUnsafe('SELECT id FROM "'+table+'" WHERE id=$1 FOR UPDATE',itemId);
  const select={version:true,deletedAt:true};
  const row=kind==='activity'?await tx.activity.findFirst({where:{id:itemId,...activityScope(u)},select}):
   kind==='request'?await tx.stockRequest.findFirst({where:{id:itemId,...scoped(u)},select}):
   await tx.checklistTemplate.findFirst({where:{id:itemId,...templateScope(u)},select});
  ensure(row,404,'Item tidak ditemukan atau di luar akses Anda.');
  ensure(row.deletedAt,409,'Pindahkan item ke Tempat sampah terlebih dahulu.');
  ensure(row.version===expected,409,'Item sudah berubah. Periksa kembali Tempat sampah.','VERSION_CONFLICT');
  const fileKeys:string[]=[];
  if(kind!=='template'){
   const where=kind==='activity'?{activityId:itemId}:{stockRequestId:itemId};
   await tx.pushDelivery.deleteMany({where:{notification:where}});
   await tx.notification.deleteMany({where});
  }
  if(kind==='activity'){
   ensure(!await tx.purchaseRequestDetail.count({where:{sourceStockAlertId:itemId}}),409,'Laporan stok ini masih menjadi sumber permintaan pembelian.');
   const where={activityId:itemId};
   const photos=await tx.attachment.findMany({where,select:{storageKey:true}});
   for(const {storageKey} of photos){
    ensure(/^[a-zA-Z0-9-]+$/.test(storageKey),409,'Foto item ini perlu diperiksa sebelum dihapus.');
    fileKeys.push(filePrefix+storageKey);
   }
   if(fileKeys.length)await tx.appConfig.createMany({data:fileKeys.map(key=>({key,value:true})),skipDuplicates:true});
   await tx.attachment.deleteMany({where});
   await tx.comment.deleteMany({where});
   await tx.activityLog.deleteMany({where});
   await tx.activity.delete({where:{id:itemId}});
  }else if(kind==='request'){
   await tx.stockDelivery.deleteMany({where:{requestId:itemId}});
   await tx.stockRequestLog.deleteMany({where:{requestId:itemId}});
   await tx.stockRequest.delete({where:{id:itemId}});
  }else{
   await tx.checklistTemplate.delete({where:{id:itemId}});
  }
  await audit(tx,u,itemId,kind.toUpperCase()+'_PURGED','Menghapus permanen satu item dari Tempat sampah.',{version:expected},{purged:true});
  return fileKeys;
 });
 if(keys.length)await cleanPurgeFiles(db,dataDir,keys).catch(()=>console.error('FORU attachment cleanup pending'));
 return {id:itemId,kind,purged:true};
}

export function trashRoutes(db:PrismaClient,dataDir:string){
 const r=Router();
 r.get('/',asyncRoute(async(req,res)=>{res.json(await listTrash(db,actor(req),trashQuery.parse(req.query)));}));
 r.post('/:kind/:id/purge',asyncRoute(async(req,res)=>{
  const target=route.parse(req.params),body=purgeInput.omit({id:true,kind:true}).parse(req.body);
  res.json(await purgeItem(db,actor(req),{...target,...body},dataDir));
 }));
 r.delete('/:kind/:id',asyncRoute(async(req,res)=>{const u=actor(req),b=route.parse(req.params),v=version.parse(req.body);await changeTrash(db,u,b.kind,b.id,v.version,false);res.json({ok:true});}));
 r.post('/:kind/:id/restore',asyncRoute(async(req,res)=>{const u=actor(req),b=route.parse(req.params),v=version.parse(req.body);await changeTrash(db,u,b.kind,b.id,v.version,true);res.json({ok:true});}));
 return r;
}
