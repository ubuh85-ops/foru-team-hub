import {Prisma,type PrismaClient,type WhatsAppSetting} from '@prisma/client';
import type {Db} from '../types.js';
import type {WhatsAppConfig} from './config.js';
import {wibDate} from '../dates.js';

export function dailyWindow(now:Date){const date=wibDate(now),start=new Date(date+'T00:00:00+07:00');return {date,start,end:new Date(start.getTime()+86400000)};}
export function summaryDue(setting:WhatsAppSetting,now:Date){
 const {start}=dailyWindow(now),slot=new Date(start.getTime()+(setting.dailySummaryHour*60+setting.dailySummaryMinute)*60000);
 return setting.enabled&&setting.dailySummaryEnabled&&now>=slot&&!!setting.dailySummarySince&&setting.dailySummarySince<=slot;
}

export async function readDailySummary(tx:Db,now:Date){
 const {date,start,end}=dailyWindow(now),outlets=await tx.outlet.findMany({where:{workspace:'PILOT',active:true},select:{id:true,name:true},orderBy:{name:'asc'}}),ids=outlets.map(o=>o.id);
 // A team group never receives private/general tasks without an outlet.
 const taskScope={workspace:'PILOT' as const,type:'TASK' as const,outletId:{in:ids},deletedAt:null};
 const active={...taskScope,status:{not:'DONE' as const},archivedAt:null};
 const requestScope={workspace:'PILOT' as const,outletId:{in:ids},deletedAt:null};
 const [tasks,today,overdue,done,states,closed,urgent,late,delivered]=await Promise.all([
  tx.activity.count({where:active}),tx.activity.count({where:{...active,dueAt:{gte:start,lt:end}}}),tx.activity.count({where:{...active,dueAt:{lt:now}}}),
  tx.activity.count({where:{...taskScope,status:'DONE',completedAt:{gte:start,lt:end}}}),
  tx.stockRequest.groupBy({by:['status'],where:{...requestScope,status:{not:'CLOSED'}},_count:{_all:true}}),
  tx.stockRequest.count({where:{...requestScope,status:'CLOSED',closedAt:{gte:start,lt:end}}}),
  tx.stockRequest.findMany({where:{...requestScope,status:'OPEN',priority:'URGENT'},select:{itemName:true,outlet:{select:{name:true}}},orderBy:[{createdAt:'asc'},{id:'asc'}],take:3}),
  tx.activity.findMany({where:{...active,dueAt:{lt:now}},select:{title:true,outlet:{select:{name:true}}},orderBy:[{dueAt:'asc'},{id:'asc'}],take:3}),
  tx.stockRequest.findMany({where:{...requestScope,status:'DELIVERED'},select:{itemName:true,outlet:{select:{name:true}}},orderBy:[{updatedAt:'asc'},{id:'asc'}],take:3})
 ]);
 const highlights=[...urgent.map(r=>r.outlet.name+' — '+r.itemName+' (Urgent) belum diproses.'),...late.map(r=>r.outlet!.name+' — '+r.title+' melewati deadline.'),...delivered.map(r=>r.outlet.name+' — '+r.itemName+' sudah dikirim, perlu konfirmasi penerimaan.')].slice(0,3).map(s=>s.replace(/[\r\n]+/g,' ').slice(0,240));
 return {date,asOf:now.toISOString(),outlets:outlets.map(o=>o.name),tasks,today,overdue,done,open:states.find(s=>s.status==='OPEN')?._count._all??0,processing:states.find(s=>s.status==='PROCESSING')?._count._all??0,delivered:states.find(s=>s.status==='DELIVERED')?._count._all??0,received:states.find(s=>s.status==='RECEIVED')?._count._all??0,closed,highlights};
}
export type DailySummary=Awaited<ReturnType<typeof readDailySummary>>;
export function dailySummaryMessage(s:DailySummary,baseUrl:string){
 const when=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'long',timeStyle:'short'}).format(new Date(s.asOf));
 return ['☕ *RINGKASAN HARIAN FORU*',when+' WIB\nSemua outlet aktif',
  '📋 *Tugas*\n• '+s.tasks+' tugas aktif\n• '+s.today+' jatuh tempo hari ini\n• '+s.overdue+' terlambat\n• '+s.done+' selesai hari ini',
  '📦 *Permintaan Barang*\n• '+s.open+' permintaan baru\n• '+s.processing+' sedang disiapkan/dibeli\n• '+s.delivered+' sudah dikirim, menunggu penerimaan\n• '+s.received+' diterima, menunggu penutupan\n• '+s.closed+' selesai hari ini',
  s.highlights.length?'⚠️ *Perlu Ditindaklanjuti*\n'+s.highlights.map((text,i)=>(i+1)+'. '+text).join('\n'):'✅ Tidak ada pekerjaan terlambat atau kebutuhan mendesak.',
  'Silakan cek penugasan masing-masing dan perbarui progres di FORU.',new URL('my-todo',baseUrl).toString(),'Sumber: FORU Team Hub · data aktual\nPesan otomatis FORU Team Hub.'].join('\n\n');
}
export async function enqueueDailyGroupSummary(db:PrismaClient,cfg:WhatsAppConfig,now=new Date()){
 if(!cfg.enabled||!cfg.dailyGroup)return;
 const setting=await db.whatsAppSetting.findUnique({where:{workspace:'PILOT'}});
 if(!setting||!summaryDue(setting,now))return;
 const key='DAILY_GROUP_SUMMARY:PILOT:'+wibDate(now);
 if(await db.whatsAppNotification.count({where:{idempotencyKey:key}}))return;
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT workspace FROM "WhatsAppSetting" WHERE workspace='PILOT' FOR UPDATE`;
  const current=await tx.whatsAppSetting.findUniqueOrThrow({where:{workspace:'PILOT'}});
  if(!summaryDue(current,now))return;
  const snapshot=await readDailySummary(tx,now);
  return tx.whatsAppNotification.createMany({skipDuplicates:true,data:[{workspace:'PILOT',eventType:'DAILY_GROUP_SUMMARY',groupId:cfg.dailyGroup!.id,summaryDate:snapshot.date,recipientId:null,message:dailySummaryMessage(snapshot,cfg.baseUrl),taskSnapshot:{...snapshot,title:'Ringkasan harian FORU',groupName:cfg.dailyGroup!.name},idempotencyKey:key}]});
 },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,timeout:15000});
}
