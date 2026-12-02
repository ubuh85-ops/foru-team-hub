import {Router} from 'express';
import {z} from 'zod';
import {WhatsAppEvent,type PrismaClient} from '@prisma/client';
import {actor} from '../auth.js';
import {owner} from '../permissions.js';
import {asyncRoute,ensure} from '../errors.js';
import {id} from '../validation.js';
import {phoneInput,normalizeWhatsAppNumber} from './message.js';
import type {WhatsAppConfig} from './config.js';
import type {createWhatsAppWorker} from './worker.js';
import {dailySummaryMessage,readDailySummary} from './daily-summary.js';

export function whatsappRoutes(db:PrismaClient,cfg:WhatsAppConfig,worker:ReturnType<typeof createWhatsAppWorker>){
 const r=Router();
 r.use((req,_res,next)=>{const u=actor(req);owner(u);ensure(u.workspace==='PILOT',403,'WhatsApp dikelola dari ruang operasional.');next();});
 r.get('/settings',asyncRoute(async(_req,res)=>{
  const setting=await db.whatsAppSetting.findUnique({where:{workspace:'PILOT'}});
  res.json({data:{enabled:setting?.enabled??false,newTaskEnabled:setting?.newTaskEnabled??true,assignmentEnabled:setting?.assignmentEnabled??false,mentionEnabled:setting?.mentionEnabled??false,stockRequestEnabled:setting?.stockRequestEnabled??false,dailySummaryEnabled:setting?.dailySummaryEnabled??false,dailySummaryHour:setting?.dailySummaryHour??9,dailySummaryMinute:setting?.dailySummaryMinute??0,dailySummaryGroup:cfg.dailyGroup?.name??null,version:setting?.version??0,enabledByEnvironment:cfg.enabled,provider:cfg.provider,transport:cfg.transport}});
 }));
 r.put('/settings',asyncRoute(async(req,res)=>{
  const u=actor(req),b=z.strictObject({enabled:z.boolean(),newTaskEnabled:z.boolean(),assignmentEnabled:z.boolean().optional(),mentionEnabled:z.boolean().optional(),stockRequestEnabled:z.boolean().optional(),dailySummaryEnabled:z.boolean().optional(),dailySummaryHour:z.number().int().min(0).max(23).optional(),dailySummaryMinute:z.number().int().min(0).max(59).optional(),version:z.number().int().min(0)}).parse(req.body);
  const {version,...values}=b;
  await db.$transaction(async tx=>{
   const previous=await tx.whatsAppSetting.findUnique({where:{workspace:'PILOT'}});
   if(values.dailySummaryEnabled)ensure(cfg.dailyGroup,409,'Tujuan grup WhatsApp belum dikonfigurasi.');
   const changedSchedule=values.dailySummaryEnabled===true&&!previous?.dailySummaryEnabled||values.dailySummaryHour!==undefined&&values.dailySummaryHour!==previous?.dailySummaryHour||values.dailySummaryMinute!==undefined&&values.dailySummaryMinute!==previous?.dailySummaryMinute||values.enabled&&!previous?.enabled;
   const schedule=changedSchedule?{dailySummarySince:new Date()}:{};
   if(version===0){
    await tx.whatsAppSetting.createMany({data:[{workspace:'PILOT'}],skipDuplicates:true});
    const row=await tx.whatsAppSetting.updateMany({where:{workspace:'PILOT',version:1,enabled:false,newTaskEnabled:true},data:{...values,...schedule,version:{increment:1}}});
    ensure(row.count===1,409,'Pengaturan berubah. Muat ulang.');
   }else{
    const row=await tx.whatsAppSetting.updateMany({where:{workspace:'PILOT',version:b.version},data:{...values,...schedule,version:{increment:1}}});
    ensure(row.count===1,409,'Pengaturan berubah. Muat ulang.');
   }
   await tx.adminLog.create({data:{workspace:'PILOT',actorId:u.id,targetId:'whatsapp',action:'WHATSAPP_SETTINGS_UPDATED',message:'Memperbarui pengaturan WhatsApp.',newValue:{...values}}});
  });res.json({ok:true});
 }));
 r.get('/connection',asyncRoute(async(_req,res)=>res.json({data:await worker.health()})));
 r.get('/daily-preview',asyncRoute(async(_req,res)=>{
  const now=new Date(),snapshot=await db.$transaction(tx=>readDailySummary(tx,now),{isolationLevel:'RepeatableRead',timeout:15000});
  res.json({data:{group:cfg.dailyGroup?.name??null,message:dailySummaryMessage(snapshot,cfg.baseUrl),asOf:snapshot.asOf}});
 }));
 r.get('/recipients',asyncRoute(async(_req,res)=>res.json({data:await db.user.findMany({where:{workspace:'PILOT'},select:{id:true,name:true,username:true,state:true,whatsappNumber:true,version:true},orderBy:{name:'asc'}})})));
 r.put('/recipients/:id',asyncRoute(async(req,res)=>{
  const u=actor(req),userId=id.parse(req.params.id),b=z.strictObject({whatsappNumber:phoneInput,version:z.number().int().positive()}).parse(req.body);
  await db.$transaction(async tx=>{
   const changed=await tx.user.updateMany({where:{id:userId,workspace:'PILOT',version:b.version},data:{whatsappNumber:b.whatsappNumber,version:{increment:1}}});
   ensure(changed.count===1,409,'Anggota berubah atau tidak ditemukan. Muat ulang.');
   await tx.adminLog.create({data:{workspace:'PILOT',actorId:u.id,targetId:userId,action:'WHATSAPP_NUMBER_UPDATED',message:'Memperbarui nomor WhatsApp anggota.',newValue:{configured:!!b.whatsappNumber}}});
  });res.json({ok:true});
 }));
 r.get('/history',asyncRoute(async(req,res)=>{
  const q=z.object({page:z.coerce.number().int().min(1).max(10000).default(1),status:z.enum(['PENDING','PROCESSING','SENT','FAILED','RETRY','SKIPPED','UNKNOWN']).optional(),eventType:z.enum(WhatsAppEvent).optional()}).parse(req.query);
  const where={workspace:'PILOT' as const,...(q.status?{status:q.status}:{}),...(q.eventType?{eventType:q.eventType}:{})};
  const [rows,total]=await db.$transaction([db.whatsAppNotification.findMany({where,orderBy:[{createdAt:'desc'},{id:'asc'}],skip:(q.page-1)*20,take:20,omit:{leaseToken:true,leaseUntil:true}}),db.whatsAppNotification.count({where})]);
  res.json({data:rows,meta:{total,page:q.page,pageSize:20,pages:Math.max(1,Math.ceil(total/20))}});
 }));
 r.post('/test',asyncRoute(async(req,res)=>{
  const u=actor(req),b=z.strictObject({recipientId:id,confirm:z.literal(true),idempotencyKey:z.string().uuid()}).parse(req.body);
  ensure(cfg.enabled,409,'Aktifkan konfigurasi WhatsApp pada server terlebih dahulu.');
  const data=await db.$transaction(async tx=>{
   const setting=await tx.whatsAppSetting.findUnique({where:{workspace:'PILOT'}});
   ensure(setting?.enabled,409,'Aktifkan notifikasi WhatsApp terlebih dahulu.');
   const recipient=await tx.user.findFirst({where:{id:b.recipientId,workspace:'PILOT',state:'ACTIVE'}});
   ensure(recipient?.whatsappNumber,400,'Pilih anggota aktif dengan nomor WhatsApp.');
   let number:string;try{number=normalizeWhatsAppNumber(recipient.whatsappNumber);}catch{ensure(false,400,'Nomor WhatsApp tidak valid.');}
   const key='TEST:'+u.id+':'+b.idempotencyKey;
   const row=await tx.whatsAppNotification.upsert({where:{idempotencyKey:key},update:{},create:{workspace:'PILOT',eventType:'TASK_CREATED_WITH_PIC',recipientId:recipient.id,recipientNumber:number!,message:'Pesan uji notifikasi WhatsApp FORU Team Hub. Pesan ini dikirim atas konfirmasi Owner.',taskSnapshot:{},isTest:true,idempotencyKey:key}});
   ensure(row.recipientId===recipient.id,409,'Kunci uji sudah digunakan untuk anggota lain.');
   return {id:row.id,status:row.status};
  });res.status(202).json({data});
 }));
 r.post('/history/:id/retry',asyncRoute(async(req,res)=>{
  const u=actor(req),notificationId=id.parse(req.params.id),b=z.strictObject({version:z.number().int().positive(),confirm:z.literal(true)}).parse(req.body);
  ensure(cfg.enabled,409,'Konfigurasi WhatsApp server belum aktif.');
  await db.$transaction(async tx=>{
   const setting=await tx.whatsAppSetting.findUnique({where:{workspace:'PILOT'}});
   ensure(setting?.enabled,409,'Aktifkan notifikasi WhatsApp terlebih dahulu.');
   const changed=await tx.whatsAppNotification.updateMany({where:{id:notificationId,workspace:'PILOT',version:b.version,status:'FAILED',safeToRetry:true},data:{status:'RETRY',nextRetryAt:new Date(),lastError:null,version:{increment:1}}});
   ensure(changed.count===1,409,'Hanya kegagalan yang dipastikan belum terkirim dapat dicoba ulang. Muat ulang riwayat.');
   await tx.adminLog.create({data:{workspace:'PILOT',actorId:u.id,targetId:notificationId,action:'WHATSAPP_RETRY_REQUESTED',message:'Owner meminta percobaan ulang notifikasi WhatsApp.'}});
  });res.status(202).json({ok:true});
 }));
 return r;
}
