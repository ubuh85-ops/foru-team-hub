import type {Prisma,WhatsAppEvent,Workspace} from '@prisma/client';
import type {Db} from '../types.js';
import {normalizeWhatsAppNumber} from './message.js';
import {eventEnabled} from './policy.js';

type Source={workspace:Workspace;eventType:WhatsAppEvent;key:string;taskId?:string;stockRequestId?:string;commentId?:string;stepId?:string;snapshot:Prisma.InputJsonObject};
async function queue(tx:Db,source:Source,recipients:string[]){
 const setting=await tx.whatsAppSetting.findUnique({where:{workspace:source.workspace}});
 const users=await tx.user.findMany({where:{id:{in:[...new Set(recipients)]},workspace:source.workspace},select:{id:true,name:true,whatsappNumber:true,state:true,preferences:{select:{commentsEnabled:true}}}});
 for(const user of users){
  let number:string|null=null,error:string|null=null;
  try{if(user.whatsappNumber)number=normalizeWhatsAppNumber(user.whatsappNumber);else error='MISSING_WHATSAPP_NUMBER';}catch{error='INVALID_WHATSAPP_NUMBER';}
  if(user.state!=='ACTIVE')error='RECIPIENT_INACTIVE';
  if(source.workspace!=='PILOT')error='DEMO_WORKSPACE';
  if(!eventEnabled(setting,source.eventType))error='NOTIFICATIONS_DISABLED';
  if(source.eventType==='MENTION'&&user.preferences?.commentsEnabled===false)error='COMMENTS_MUTED';
  const key=[source.eventType,source.key,user.id].join(':');
  const added=await tx.whatsAppNotification.createMany({skipDuplicates:true,data:[{
   workspace:source.workspace,eventType:source.eventType,taskId:source.taskId,stockRequestId:source.stockRequestId,commentId:source.commentId,stepId:source.stepId,
   recipientId:user.id,recipientNumber:number,status:error?'SKIPPED':'PENDING',lastError:error,
   idempotencyKey:key,taskSnapshot:{...source.snapshot,picName:user.name}
  }]});
  // A later assignment replaces an earlier unsent assignment, including A → B → A.
  if(added.count&&['ACTIVITY_ASSIGNED','CHECKLIST_ASSIGNED','STOCK_REQUEST_ASSIGNED'].includes(source.eventType)){
   await tx.whatsAppNotification.updateMany({where:{workspace:source.workspace,recipientId:user.id,status:{in:['PENDING','RETRY']},idempotencyKey:{not:key},...(source.stockRequestId?{stockRequestId:source.stockRequestId,eventType:'STOCK_REQUEST_ASSIGNED'}:{taskId:source.taskId,...(source.stepId?{stepId:source.stepId,eventType:'CHECKLIST_ASSIGNED'}:{eventType:{in:['TASK_CREATED_WITH_PIC','TASK_INITIAL_PIC_ASSIGNED','ACTIVITY_ASSIGNED']}})})},data:{status:'SKIPPED',lastError:'EVENT_SUPERSEDED',safeToRetry:false,nextRetryAt:null,version:{increment:1}}});
  }
 }
}

export async function recordActivityAssignments(tx:Db,activityId:string,previous:string[]=[],created=false){
 await tx.$queryRaw`SELECT id FROM "Activity" WHERE id=${activityId} FOR UPDATE`;
 const a=await tx.activity.findUniqueOrThrow({where:{id:activityId},include:{members:true,outlet:true}});
 if(a.deletedAt||a.archivedAt||a.status==='DONE')return;
 const ids=[...new Set([a.picId,...a.members.map(m=>m.userId)].filter((v):v is string=>v!==null))];
 if(a.type==='TASK'&&!a.whatsappInitialAssignmentAt&&!previous.length){
  await recordTaskAssignment(tx,a.id,created?'TASK_CREATED_WITH_PIC':'TASK_INITIAL_PIC_ASSIGNED');return;
 }
 await queue(tx,{workspace:a.workspace,eventType:'ACTIVITY_ASSIGNED',taskId:a.id,key:a.id+':'+a.version,snapshot:{title:a.title,description:a.description,outlet:a.outlet?.name??null,priority:a.priority,dueAt:a.dueAt?.toISOString()??null,kind:a.type}},ids.filter(id=>!previous.includes(id)));
}

export async function recordChecklistAssignment(tx:Db,activityId:string,stepId:string,previous:string[]=[]){
 const a=await tx.activity.findUniqueOrThrow({where:{id:activityId},include:{outlet:true}});
 const step=await tx.checklistStep.findUnique({where:{id:stepId},include:{assignees:true}});
 if(!step||step.activityId!==a.id||step.done||a.deletedAt||a.archivedAt||a.status==='DONE')return;
 const ids=[...new Set([step.picId,...step.assignees.map(s=>s.userId)].filter((v):v is string=>v!==null))];
 await queue(tx,{workspace:a.workspace,eventType:'CHECKLIST_ASSIGNED',taskId:a.id,stepId:step.id,key:[a.id,a.version,step.id].join(':'),snapshot:{title:a.title,step:step.label,description:step.description,outlet:a.outlet?.name??null,priority:a.priority,dueAt:(step.dueAt??a.dueAt)?.toISOString()??null}},ids.filter(id=>!previous.includes(id)));
}

export async function recordMention(tx:Db,activityId:string,commentId:string,author:{id:string;name:string},recipients:string[]){
 const a=await tx.activity.findUniqueOrThrow({where:{id:activityId},include:{outlet:true}});
 const c=await tx.comment.findUniqueOrThrow({where:{id:commentId}});
 await queue(tx,{workspace:a.workspace,eventType:'MENTION',taskId:a.id,commentId,key:commentId,snapshot:{title:a.title,description:c.body,actorName:author.name,outlet:a.outlet?.name??null}},recipients.filter(id=>id!==author.id));
}

export async function recordStockRequest(tx:Db,requestId:string,eventType:Extract<WhatsAppEvent,`STOCK_REQUEST_${string}`>,recipients:string[],detail:{quantity?:number;remaining?:number;deliveryId?:string;actorName?:string}={}){
 const r=await tx.stockRequest.findUniqueOrThrow({where:{id:requestId},include:{outlet:true}});
 if(r.deletedAt)return;
 const users=await tx.user.findMany({where:{id:{in:recipients},workspace:r.workspace,state:'ACTIVE',OR:[{role:'OWNER'},{outlets:{some:{outletId:r.outletId}}}]},select:{id:true}});
 await queue(tx,{workspace:r.workspace,eventType,stockRequestId:r.id,key:[r.id,detail.deliveryId??r.version].join(':'),snapshot:{title:r.itemName,description:r.notes,outlet:r.outlet.name,priority:r.priority,number:(r.workspace==='DEMO'?'DEMO-REQ-':'REQ-')+String(r.sequence).padStart(6,'0'),quantity:detail.quantity??Number(r.requestedQuantity),unit:r.unit,...(detail.deliveryId?{deliveryId:detail.deliveryId}:{}),remaining:detail.remaining??null,actorName:detail.actorName??null}},users.map(u=>u.id));
}

// Called inside each existing task transaction. Workers only see committed rows.
export async function recordTaskAssignment(tx:Db,taskId:string,eventType:WhatsAppEvent){
 await tx.$queryRaw`SELECT id FROM "Activity" WHERE id=${taskId} FOR UPDATE`;
 const task=await tx.activity.findUniqueOrThrow({where:{id:taskId},include:{members:true,outlet:{select:{name:true}}}});
 if(task.type!=='TASK'||task.whatsappInitialAssignmentAt)return;
 const recipients=[...new Set([task.picId,...task.members.map(m=>m.userId)].filter((v):v is string=>v!==null))];
 if(!recipients.length)return;
 await tx.activity.update({where:{id:taskId},data:{whatsappInitialAssignmentAt:new Date()}});
 const setting=await tx.whatsAppSetting.findUnique({where:{workspace:task.workspace}});
 const users=await tx.user.findMany({where:{id:{in:recipients},workspace:task.workspace},select:{id:true,name:true,whatsappNumber:true,state:true}});
 for(const user of users){
  let number:string|null=null,error:string|null=null;
  try{if(user.whatsappNumber)number=normalizeWhatsAppNumber(user.whatsappNumber);else error='MISSING_WHATSAPP_NUMBER';}
  catch{error='INVALID_WHATSAPP_NUMBER';}
  if(user.state!=='ACTIVE')error='RECIPIENT_INACTIVE';
  if(task.workspace!=='PILOT')error='DEMO_WORKSPACE';
  if(!setting?.enabled||!setting.newTaskEnabled)error='NOTIFICATIONS_DISABLED';
  await tx.whatsAppNotification.create({data:{
   workspace:task.workspace,eventType,taskId,recipientId:user.id,recipientNumber:number,
   status:error?'SKIPPED':'PENDING',lastError:error,
   idempotencyKey:[eventType,task.id,user.id].join(':'),
   taskSnapshot:{title:task.title,description:task.description,outlet:task.outlet?.name??null,priority:task.priority,dueAt:task.dueAt?.toISOString()??null,picName:user.name}
  }});
 }
}
