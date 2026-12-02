import {recordActivityAssignments,recordChecklistAssignment} from './whatsapp/outbox.js';
import {createHash} from 'node:crypto';
import type {PrismaClient} from '@prisma/client';
import {z} from 'zod';
import {activity,activityInclude,addNote,log,notify} from './activities.js';
import type {ActivityRow} from './activities.js';
import {activityDto,validateTeam} from './task-core.js';
import {canManage} from './permissions.js';
import {ensure,ApiError} from './errors.js';
import type {Actor,Db} from './types.js';
import {normalize} from './validation.js';
import {checklistInput,taskInput,contracts,normalizePriority,normalizeStatus} from './mcp-contracts.js';

type Item=z.infer<typeof checklistInput>;
type TaskInput=z.infer<typeof taskInput>;
export type Change=z.infer<typeof contracts.foru_update_task>;
export const teamIds=(a:ActivityRow)=>[...(a.picId?[a.picId]:[]),...a.members.map(m=>m.userId)];
const distinct=(ids:string[])=>[...new Set(ids)];
const stepIds=(s:ActivityRow['steps'][number])=>distinct([...(s.picId?[s.picId]:[]),...s.assignees.map(p=>p.userId)]);
const date=(s:string|null|undefined)=>s?new Date(s):null;
export function taskData(a:ActivityRow){
 const checked=a.steps.filter(s=>s.done).length;
 return {task_id:a.id,title:a.title,description:a.description,status:a.status==='OPEN'?'TO_DO':a.status,priority:a.priority==='NORMAL'?'MEDIUM':a.priority,outlet_id:a.outletId,start_date:a.startAt,due_date:a.dueAt,assigned_user_ids:teamIds(a),primary_pic_id:a.picId,version:a.version,archived:!!a.archivedAt||a.status==='DONE',created_at:a.createdAt,completed_at:a.completedAt,checklist_total:a.steps.length,checklist_completed:checked,progress:a.steps.length?Math.round(checked*10000/a.steps.length)/100:null};
}
export function stepsData(a:ActivityRow){return a.steps.map((s,sort_order)=>({checklist_id:s.id,task_id:a.id,title:s.label,description:s.description,due_date:s.dueAt,assigned_user_ids:stepIds(s),status:s.done?'COMPLETED':'PENDING',completed_at:s.checkedAt,completed_by:s.checkedById,sort_order}));}
export async function getTask(db:PrismaClient|Db,u:Actor,id:string){
 const a=await activity(db,u,id);ensure(a.type==='TASK',404,'Tugas tidak ditemukan.','TASK_NOT_FOUND');return a;
}
export async function lockTask(tx:Db,u:Actor,id:string,version?:number){
 await getTask(tx,u,id);
 await tx.$queryRaw`SELECT id FROM "Activity" WHERE id=${id} FOR UPDATE`;
 const a=await getTask(tx,u,id);
 ensure(version===undefined||version===a.version,409,'Tugas berubah. Baca ulang detail.','CONFLICT');
 return a;
}
async function validateAssignments(tx:Db,u:Actor,outlet:string|null,ids:string[]){
 try{await validateTeam(tx,u,outlet,ids[0]??null,ids.slice(1));}catch(e){if(e instanceof ApiError&&e.message.startsWith('Pilih anggota'))throw new ApiError(400,e.message,'MEMBER_NOT_FOUND');throw e;}
}
function checkStepTeam(ids:string[],team:string[]){ensure(ids.every(id=>team.includes(id)),400,'PIC checklist harus menjadi anggota tugas.');}
function stepValues(item:Item,team:string[]){
 const ids=distinct(item.assigned_user_ids??[]);checkStepTeam(ids,team);
 return {label:item.title,description:item.description??'',dueAt:date(item.due_date),picId:ids[0]??null,assignees:{create:ids.slice(1).map(userId=>({userId}))}};
}
function datesInOrder(start:Date|null,end:Date|null){ensure(!start||!end||start<=end,400,'Deadline mendahului tanggal mulai.','INVALID_DATE');}
export function fingerprint(input:unknown):string{
 return createHash('sha256').update(JSON.stringify(input,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex');
}
async function receipt(tx:Db,u:Actor,key:string,digest:string){
 const row=await tx.mcpReceipt.upsert({where:{actorId_key:{actorId:u.id,key}},create:{actorId:u.id,key,digest},update:{key}});
 ensure(row.digest===digest,409,'Kunci percobaan ulang sudah dipakai untuk isi lain.','CONFLICT');return row;
}
export async function reserveBatch(db:PrismaClient,u:Actor,key:string,tasks:unknown[]){await db.$transaction(tx=>receipt(tx,u,'batch:'+key,fingerprint(tasks)));}
export async function createTask(db:PrismaClient,u:Actor,key:string,input:TaskInput){
 return db.$transaction(async tx=>{
  const existing=await receipt(tx,u,key,fingerprint(input));
  if(existing.taskId)return taskData(await getTask(tx,u,existing.taskId));
  const team=distinct(input.assigned_user_ids??[]),outlet=input.outlet_id??null;
  await validateAssignments(tx,u,outlet,team);
  const status=normalizeStatus(input.status??'TO_DO'),steps=input.checklists??[],startAt=date(input.start_date),dueAt=date(input.due_date);
  datesInOrder(startAt,dueAt);
  if(status==='DONE')ensure(team[0]===u.id&&!steps.length,403,'Hanya PIC utama dapat menutup tugas dengan checklist selesai.');
  const ordered=steps.map((s,i)=>({s,order:s.sort_order??i})).sort((a,b)=>a.order-b.order);
  const a=await tx.activity.create({data:{type:'TASK',workspace:u.workspace,createdById:u.id,title:input.title,normalizedTitle:normalize(input.title),description:input.description??'',priority:normalizePriority(input.priority??'MEDIUM'),status,completedAt:status==='DONE'?new Date():null,outletId:outlet,startAt,dueAt,picId:team[0]??null,members:{create:team.slice(1).map(userId=>({userId}))},steps:{create:ordered.map(({s},position)=>({...stepValues(s,team),position}))}},include:activityInclude});
  await log(tx,u,a.id,'CREATED','Membuat tugas.',{},{...taskData(a),steps:stepsData(a)});
  await notify(tx,u,a,'ASSIGNMENT','Penugasan baru: '+a.title);
  await recordActivityAssignments(tx,a.id,[],true);
  for(const body of input.notes??[])await addNote(tx,u,a,body);
  await tx.mcpReceipt.update({where:{actorId_key:{actorId:u.id,key}},data:{taskId:a.id}});
  return taskData(a);
 });
}
export async function updateTask(tx:Db,u:Actor,a:ActivityRow,b:Change,mode:'edit'|'assign'|'unassign'|'archive'){
 ensure(canManage(u,a),403,'Anda tidak dapat mengubah tugas ini.');
 if(mode==='archive')ensure(u.role!=='STAFF',403,'Hanya Owner atau Leader dapat mengarsipkan.');
 if(mode==='archive'&&(a.archivedAt||a.status==='DONE'))return taskData(a);
 if(a.archivedAt&&b.reopen)ensure(u.role!=='STAFF'&&await tx.activityLog.count({where:{activityId:a.id,action:'ARCHIVED',source:'MCP'}}),403,'Arsip ini tidak dapat dibuka kembali.');
 ensure(!a.archivedAt||b.reopen,409,'Buka kembali tugas yang diarsipkan.');
 ensure(a.status!=='DONE'||b.reopen||b.status==='OPEN'||b.status==='TO_DO',409,'Buka kembali tugas sebelum diubah.');
 const oldTeam=teamIds(a),selected=b.assigned_user_ids??oldTeam;
 const team=distinct(mode==='assign'?[...oldTeam,...selected]:mode==='unassign'?oldTeam.filter(x=>!selected.includes(x)):selected);
 const primary=mode==='unassign'?(a.picId&&team.includes(a.picId)?a.picId:null):mode==='assign'?(a.picId??selected[0]??null):b.assigned_user_ids!==undefined?team[0]??null:a.picId;
 const members=team.filter(id=>id!==primary);
 const outlet=b.outlet_id===undefined?a.outletId:b.outlet_id;
 await validateAssignments(tx,u,outlet,team);
 const status=b.status?normalizeStatus(b.status):b.reopen&&a.status==='DONE'?'OPEN':a.status;
 if(status==='DONE'&&a.status!=='DONE')ensure(a.picId===u.id&&primary===u.id&&a.steps.every(s=>s.done),403,'Hanya PIC utama dapat menutup tugas setelah semua langkah selesai.');
 if(a.status==='DONE')ensure(status==='OPEN',400,'Tugas selesai hanya dapat dibuka kembali.','INVALID_STATUS');
 const startAt=b.start_date===undefined?a.startAt:date(b.start_date),dueAt=b.due_date===undefined?a.dueAt:date(b.due_date);datesInOrder(startAt,dueAt);
 const result=await tx.activity.update({where:{id:a.id},data:{title:b.title,normalizedTitle:b.title?normalize(b.title):undefined,description:b.description,priority:b.priority?normalizePriority(b.priority):undefined,status,startAt,dueAt,outletId:outlet,picId:primary,archivedAt:mode==='archive'?new Date():b.reopen?null:a.archivedAt,completedAt:status==='DONE'?a.completedAt??new Date():null,version:{increment:1},members:{deleteMany:{},create:members.map(userId=>({userId}))}}});
 await tx.stepAssignment.deleteMany({where:{step:{activityId:a.id},userId:{notIn:team}}});
 await tx.checklistStep.updateMany({where:{activityId:a.id,picId:{notIn:team}},data:{picId:null}});
 await recordActivityAssignments(tx,a.id,oldTeam);
 const after=await tx.activity.findUniqueOrThrow({where:{id:a.id},include:activityInclude});
 await log(tx,u,a.id,mode==='archive'?'ARCHIVED':b.reopen?'REOPENED':'UPDATED','Memperbarui tugas.',taskData(a),taskData(after));
 await notify(tx,u,result,status==='DONE'?'COMPLETION':team.some(id=>!oldTeam.includes(id))?'REASSIGNMENT':'UPDATE','Tugas diperbarui: '+result.title);
 return taskData(after);
}
export type StepChange=Partial<Item>&{checklist_id?:string};
export async function changeStep(tx:Db,u:Actor,a:ActivityRow,mode:'create'|'edit'|'check'|'uncheck'|'remove',input:StepChange){
 const old=a.steps.find(s=>s.id===input.checklist_id),toggle=mode==='check'||mode==='uncheck';
 ensure(!a.archivedAt&&a.status!=='DONE',409,'Tugas sudah diarsipkan.');
 ensure(mode==='create'||old,404,'Langkah tidak ditemukan.');
 ensure(toggle?activityDto(a,u).steps.find(s=>s.id===old?.id)?.canCheck:canManage(u,a),403,'Anda tidak dapat mengubah langkah ini.');
 if(toggle&&old?.done===(mode==='check'))return {checklist_id:old.id,task_progress:taskData(a).progress,status:old.done?'COMPLETED':'PENDING',version:a.version};
 const previous=stepsData(a),team=teamIds(a),ids=input.assigned_user_ids?distinct(input.assigned_user_ids):undefined;if(ids)checkStepTeam(ids,team);
 let stepId=old?.id;
 if(mode==='create'){
  ensure(a.steps.length<60&&input.title,400,'Maksimal 60 langkah. Judul wajib diisi.');
  const position=Math.max(-1,...a.steps.map(s=>s.position))+1;
  stepId=(await tx.checklistStep.create({data:{activityId:a.id,position,...stepValues({...input,title:input.title},team)}})).id;
 }else if(mode==='remove')await tx.checklistStep.delete({where:{id:stepId}});
 else await tx.checklistStep.update({where:{id:stepId},data:toggle?{done:mode==='check',checkedAt:mode==='check'?new Date():null,checkedById:mode==='check'?u.id:null}:{label:input.title,description:input.description,dueAt:input.due_date===undefined?undefined:date(input.due_date),...(ids?{picId:ids[0]??null,assignees:{deleteMany:{},create:ids.slice(1).map(userId=>({userId}))}}:{})}});
 if(input.sort_order!==undefined||mode==='remove'){
  const order=a.steps.map(s=>s.id).filter(id=>id!==stepId);
  if(mode!=='remove')order.splice(input.sort_order??order.length,0,stepId!);
  await tx.$executeRaw`UPDATE "ChecklistStep" SET position=-position-1 WHERE "activityId"=${a.id}`;
  for(const [position,id] of order.entries())await tx.checklistStep.update({where:{id},data:{position}});
 }
 const after=await tx.activity.update({where:{id:a.id},data:{version:{increment:1},status:mode==='check'&&a.status==='OPEN'?'IN_PROGRESS':a.status},include:activityInclude});
 await log(tx,u,a.id,'CHECKLIST_UPDATED','Memperbarui checklist.',previous,stepsData(after));
 if(mode==='create'||mode==='edit')await recordChecklistAssignment(tx,a.id,stepId!,old?stepIds(old):[]);
 const assigned=ids?.filter(id=>!old||!stepIds(old).includes(id))??[];
 await notify(tx,u,a,'UPDATE','Checklist diperbarui: '+a.title,[],assigned);
 if(assigned.length)await tx.notification.createMany({data:assigned.filter(id=>id!==u.id).map(recipientId=>({workspace:u.workspace,activityId:a.id,recipientId,type:'ASSIGNMENT',text:'Checklist ditugaskan kepada Anda: '+a.title}))});
 return {checklist_id:stepId,task_progress:taskData(after).progress,version:after.version,status:mode==='remove'?'REMOVED':after.steps.find(s=>s.id===stepId)?.done?'COMPLETED':'PENDING'};
}
