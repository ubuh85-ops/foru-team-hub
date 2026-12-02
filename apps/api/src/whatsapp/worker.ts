import {randomUUID} from 'node:crypto';
import type {PrismaClient,WhatsAppNotification} from '@prisma/client';
import type {WhatsAppConfig} from './config.js';
import {normalizeWhatsAppNumber,snapshotSchema,taskMessage,actionSnapshotSchema,actionMessage} from './message.js';
import {OpenClawWhatsAppProvider,type WhatsAppProvider} from './provider.js';
import {canViewActivity} from '../permissions.js';
import {eventEnabled} from './policy.js';
import {enqueueDailyGroupSummary} from './daily-summary.js';
import {wibDate} from '../dates.js';

export function createWhatsAppWorker(db:PrismaClient,cfg:WhatsAppConfig,provider:WhatsAppProvider=new OpenClawWhatsAppProvider(cfg)){
 let running=false,stopping=false;
 async function validRecipient(row:WhatsAppNotification){
  if(row.eventType==='DAILY_GROUP_SUMMARY'){
   if(!cfg.dailyGroup||row.groupId!==cfg.dailyGroup.id)return 'GROUP_TARGET_CHANGED';
   return row.summaryDate===wibDate(new Date())?null:'SUMMARY_EXPIRED';
  }
  if(!row.recipientId)return 'RECIPIENT_INACTIVE';
  const user=await db.user.findFirst({where:{id:row.recipientId,workspace:'PILOT',state:'ACTIVE'},include:{outlets:true}});
  if(!user)return 'RECIPIENT_INACTIVE';
  let phone:string;try{phone=normalizeWhatsAppNumber(user.whatsappNumber||'');}catch{return 'INVALID_WHATSAPP_NUMBER';}
  if(phone!==row.recipientNumber)return 'RECIPIENT_NUMBER_CHANGED';
  if(row.isTest)return null;
  if(row.stockRequestId){
   const r=await db.stockRequest.findFirst({where:{id:row.stockRequestId,workspace:'PILOT',deletedAt:null},include:{deliveries:{orderBy:[{deliveredAt:'desc'},{id:'desc'}]}}});
   if(!r)return 'REQUEST_UNAVAILABLE';
   if(user.role!=='OWNER'&&!user.outlets.some(o=>o.outletId===r.outletId))return 'OUTLET_ACCESS_REVOKED';
   const snapshot=actionSnapshotSchema.parse(row.taskSnapshot);
   if(snapshot.deliveryId&&r.deliveries[0]?.id!==snapshot.deliveryId)return 'EVENT_SUPERSEDED';
   if(row.eventType==='STOCK_REQUEST_CREATED'){
    if(r.status!=='OPEN'||r.fulfillmentPicId)return 'EVENT_SUPERSEDED';
    if(user.role==='LEADER')return null;
    const leaders=await db.user.count({where:{workspace:'PILOT',state:'ACTIVE',role:'LEADER',outlets:{some:{outletId:r.outletId}}}});
    return user.role==='OWNER'&&!leaders?null:'RECIPIENT_UNASSIGNED';
   }
   if(row.eventType==='STOCK_REQUEST_ASSIGNED')return r.fulfillmentPicId===user.id&&['OPEN','PROCESSING','RECEIVED'].includes(r.status)?null:'RECIPIENT_UNASSIGNED';
   if(row.eventType==='STOCK_REQUEST_PROCESSING')return r.requesterId===user.id&&r.status==='PROCESSING'?null:'EVENT_SUPERSEDED';
   if(row.eventType==='STOCK_REQUEST_DELIVERED')return r.requesterId===user.id&&r.status==='DELIVERED'?null:'EVENT_SUPERSEDED';
   if(row.eventType==='STOCK_REQUEST_RECEIVED')return r.fulfillmentPicId===user.id&&r.status==='RECEIVED'?null:'EVENT_SUPERSEDED';
   if(row.eventType==='STOCK_REQUEST_CLOSED')return r.fulfillmentPicId===user.id&&r.status==='CLOSED'?null:'EVENT_SUPERSEDED';
   return 'EVENT_SUPERSEDED';
  }
  const task=await db.activity.findFirst({where:{id:row.taskId!,workspace:'PILOT',deletedAt:null,...(row.eventType==='MENTION'?{}:{archivedAt:null,status:{not:'DONE' as const}})},include:{members:true}});
  if(!task)return 'TASK_UNAVAILABLE';
  if(!canViewActivity({...user,outletIds:user.outlets.map(o=>o.outletId)},task))return 'OUTLET_ACCESS_REVOKED';
  if(row.eventType==='MENTION'){
   if((await db.notificationPreference.findUnique({where:{userId:user.id}}))?.commentsEnabled===false)return 'COMMENTS_MUTED';
   return row.commentId&&await db.commentMention.count({where:{commentId:row.commentId,userId:user.id,comment:{activityId:task.id}}})?null:'MENTION_UNAVAILABLE';
  }
  if(row.eventType==='CHECKLIST_ASSIGNED'){
   const step=await db.checklistStep.findFirst({where:{id:row.stepId!,activityId:task.id,done:false},include:{assignees:true}});
   return step&&(step.picId===user.id||step.assignees.some(s=>s.userId===user.id))?null:'RECIPIENT_UNASSIGNED';
  }
  if(task.picId!==user.id&&!task.members.some(m=>m.userId===user.id))return 'RECIPIENT_UNASSIGNED';
  if(task.outletId&&user.role!=='OWNER'&&!user.outlets.some(o=>o.outletId===task.outletId))return 'OUTLET_ACCESS_REVOKED';
  return null;
 }
 async function dispatch(){
  if(running||stopping)return {busy:true};
  running=true;
  try{
   try{await enqueueDailyGroupSummary(db,cfg);}catch{console.error('FORU daily summary preparation failed');}
   // A crashed worker may already have submitted its message. Re-sending is unsafe.
   await db.whatsAppNotification.updateMany({where:{status:'PROCESSING',leaseUntil:{lte:new Date()}},data:{status:'UNKNOWN',safeToRetry:false,lastError:'WORKER_INTERRUPTED_OUTCOME_UNKNOWN',leaseToken:null,leaseUntil:null,version:{increment:1}}});
   let processed=0;
   for(let i=0;i<8&&!stopping;i++){
    const token=randomUUID(),now=new Date();
    const row=await db.$transaction(async tx=>{
     const rows=await tx.$queryRaw<WhatsAppNotification[]>`SELECT * FROM "WhatsAppNotification" WHERE status IN ('PENDING','RETRY') AND ("nextRetryAt" IS NULL OR "nextRetryAt"<=${now}) ORDER BY "createdAt",id LIMIT 1 FOR UPDATE SKIP LOCKED`;
     if(!rows[0])return null;
     return tx.whatsAppNotification.update({where:{id:rows[0].id},data:{status:'PROCESSING',leaseToken:token,leaseUntil:new Date(Date.now()+Math.max(90000,cfg.timeoutMs+30000)),version:{increment:1}}});
    });
    if(!row)break;
    const finish=async(data:Parameters<typeof db.whatsAppNotification.updateMany>[0]['data'])=>db.whatsAppNotification.updateMany({where:{id:row.id,status:'PROCESSING',leaseToken:token},data:{...data,leaseToken:null,leaseUntil:null,version:{increment:1}}});
    let submissionStarted=false;
    try{
     const setting=await db.whatsAppSetting.findUnique({where:{workspace:'PILOT'}});
     const disabled=!cfg.enabled||!setting?.enabled||!row.isTest&&!eventEnabled(setting,row.eventType)||row.workspace!=='PILOT';
     const invalid=disabled?'NOTIFICATIONS_DISABLED':await validRecipient(row);
     if(invalid){await finish({status:'SKIPPED',safeToRetry:false,lastError:invalid,nextRetryAt:null});continue;}
     const legacy=row.eventType==='TASK_CREATED_WITH_PIC'||row.eventType==='TASK_INITIAL_PIC_ASSIGNED';
     const message=row.isTest||row.eventType==='DAILY_GROUP_SUMMARY'?row.message:legacy?taskMessage(snapshotSchema.parse(row.taskSnapshot),row.taskId!,cfg.baseUrl):actionMessage(row.eventType,actionSnapshotSchema.parse(row.taskSnapshot),row,cfg.baseUrl);
     await db.whatsAppNotification.updateMany({where:{id:row.id,leaseToken:token,status:'PROCESSING'},data:{message,attemptCount:{increment:1}}});
     submissionStarted=true;
     const result=await provider.send({to:row.eventType==='DAILY_GROUP_SUMMARY'?row.groupId!:row.recipientNumber!,message,key:row.idempotencyKey});
     const retry=result.status==='RETRY'&&row.attemptCount<cfg.maxRetries;
     const interval=cfg.retrySeconds[Math.min(row.attemptCount,cfg.retrySeconds.length-1)];
     await finish({
      status:result.status==='RETRY'&&!retry?'FAILED':result.status,
      providerMessageId:result.messageId,providerResponse:result.response,lastError:result.error??null,
      safeToRetry:['FAILED','RETRY'].includes(result.status),
      nextRetryAt:retry?new Date(Date.now()+interval*1000):null,
      sentAt:result.status==='SENT'?new Date():null
     });
     processed++;
    }catch{
     // Includes database failures after a send. Preserve ambiguity across restarts.
     await finish({status:submissionStarted?'UNKNOWN':'RETRY',safeToRetry:!submissionStarted,lastError:submissionStarted?'WORKER_OUTCOME_UNKNOWN':'WORKER_PREPARATION_FAILED',nextRetryAt:submissionStarted?null:new Date(Date.now()+60000)}).catch(()=>{});
    }
   }
   return {processed};
  }finally{running=false;}
 }
 return {dispatch,health:()=>provider.health(),stop:()=>{stopping=true;}};
}
