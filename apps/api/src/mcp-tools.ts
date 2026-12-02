import {Prisma,type PrismaClient} from '@prisma/client';
import {z} from 'zod';
import {contracts,filterInput,normalizeStatus,normalizePriority,type ToolName,taskInput} from './mcp-contracts.js';
import {getTask,lockTask,createTask,reserveBatch,taskData,stepsData,updateTask,changeStep,fingerprint} from './mcp-task-service.js';
import {activityInclude,addNote} from './activities.js';
import {activityScope,owner} from './permissions.js';
import {ensure,ApiError} from './errors.js';
import {policy,type createJobs} from './push.js';
import {periodRange} from './dates.js';
import {listStock,listStockRequests} from './mcp-stock.js';
import type {Actor} from './types.js';

const person={id:true,name:true,username:true,role:true};
export function failure(e:unknown,readOnly=false){
 if(e instanceof z.ZodError){const issue=e.issues[0],field=issue?.path.at(-1);return {code:field==='status'||issue?.path.includes('status')?'INVALID_STATUS':String(field).includes('date')||issue?.code==='invalid_format'?'INVALID_DATE':'VALIDATION_ERROR',message:issue?.message??'Input tidak valid.'};}
 if(e instanceof ApiError)return {code:e.code!=='REQUEST_ERROR'?e.code:({400:'VALIDATION_ERROR',401:'UNAUTHORIZED',403:'FORBIDDEN',404:'TASK_NOT_FOUND',409:'CONFLICT'}[e.status]??'INTERNAL_ERROR'),message:e.message,details:e.details};
 if(e instanceof Prisma.PrismaClientKnownRequestError&&['P2034','P2002','P2025'].includes(e.code))return {code:'CONFLICT',message:'Data berubah. Periksa kembali sebelum mencoba.'};
 return {code:'INTERNAL_ERROR',message:readOnly?'Data belum dapat dibaca. Coba lagi.':'Operasi belum berhasil. Coba lagi dengan kunci permintaan yang sama.'};
}
function dateRange(from?:string,to?:string){
 if(!from&&!to)return undefined;
 ensure(!from||!to||from<=to,400,'Rentang tanggal terbalik.','INVALID_DATE');
 return {gte:from?new Date(from+'T00:00:00+07:00'):undefined,lt:to?new Date(new Date(to+'T00:00:00+07:00').getTime()+86400000):undefined};
}
export function taskFilter(u:Actor,q:z.infer<typeof filterInput>,report=false):Prisma.ActivityWhereInput{
 const and:Prisma.ActivityWhereInput[]=[activityScope(u),{type:'TASK',deletedAt:null}];
 if(q.archived===true)and.push({OR:[{archivedAt:{not:null}},{status:'DONE'}]});
 else if(q.archived===false||!report&&!q.status?.includes('DONE'))and.push({archivedAt:null,status:{not:'DONE'}});
 if(q.outlet_id!==undefined){ensure(!q.outlet_id||u.outletIds.includes(q.outlet_id),403,'Outlet di luar akses.');and.push({outletId:q.outlet_id});}
 if(q.assigned_user_ids?.length)and.push({OR:[{picId:{in:q.assigned_user_ids}},{members:{some:{userId:{in:q.assigned_user_ids}}}}]});
 if(q.unassigned!==undefined){const empty={picId:null,members:{none:{}}};and.push(q.unassigned?empty:{NOT:empty});}
 if(q.overdue!==undefined){const late={status:{not:'DONE' as const},archivedAt:null,dueAt:{lt:new Date()}};and.push(q.overdue?late:{NOT:late});}
 if(q.keyword)and.push({OR:[{title:{contains:q.keyword,mode:'insensitive'}},{description:{contains:q.keyword,mode:'insensitive'}}]});
 and.push({priority:q.priority?normalizePriority(q.priority):undefined,status:q.status?.length?{in:q.status.map(normalizeStatus)}:undefined,dueAt:dateRange(q.due_from,q.due_to),createdAt:dateRange(q.created_from,q.created_to),completedAt:dateRange(q.completed_from,q.completed_to)});
 return {AND:and};
}
import {changeTrash,listTrash,purgeItem,trashQuery} from './trash.js';
type Jobs=ReturnType<typeof createJobs>;
export async function runTool(db:PrismaClient,u:Actor,name:ToolName,input:unknown,jobs:Jobs,enabled:boolean,dataDir:string){
 ensure(u.workspace==='PILOT'&&u.state==='ACTIVE',403,'Gunakan akun operasional aktif.');
 switch(name){
 case 'foru_list_trash':{const {outlet_id,...q}=contracts[name].parse(input);return listTrash(db,u,trashQuery.parse({...q,outletId:outlet_id}));}
 case 'foru_trash_task':{const {task_id,version}=contracts[name].parse(input);await changeTrash(db,u,'activity',task_id,version,false,true);return {id:task_id,trashed:true};}
 case 'foru_purge_item':return purgeItem(db,u,contracts[name].parse(input),dataDir);
 case 'foru_create_task':{const {idempotency_key,...b}=contracts[name].parse(input);return createTask(db,u,'single:'+idempotency_key,b);}
 case 'foru_bulk_create_tasks':{
  const {idempotency_key,tasks}=contracts[name].extend({tasks:z.array(z.unknown()).min(1).max(50)}).parse(input);
  await reserveBatch(db,u,idempotency_key,tasks);const results=[];
  for(const [index,raw] of tasks.entries())try{results.push({index,success:true,data:await createTask(db,u,'item:'+fingerprint([idempotency_key,index]),taskInput.parse(raw))});}catch(e){results.push({index,success:false,error:failure(e)});}
  return {total:tasks.length,succeeded:results.filter(r=>r.success).length,results};
 }
 case 'foru_list_members':{
  const q=contracts[name].parse(input);
  if(q.outlet_id)ensure(u.outletIds.includes(q.outlet_id),403,'Outlet di luar akses Anda.');
  const where:Prisma.UserWhereInput={workspace:u.workspace,state:'ACTIVE',...(q.outlet_id?{OR:[{role:'OWNER'},{outlets:{some:{outletId:q.outlet_id}}}]}:{})};
  if(q.name){const term=q.resolve?{equals:q.name,mode:'insensitive' as const}:{contains:q.name,mode:'insensitive' as const};where.AND=[{OR:[{name:term},{username:term}]}];}
  const rows=await db.user.findMany({where,select:person,orderBy:[{name:'asc'},{id:'asc'}]});
  if(q.resolve){ensure(q.name&&rows.length,404,'Anggota tidak ditemukan.','MEMBER_NOT_FOUND');if(rows.length>1)throw new ApiError(409,'Pilih anggota berdasarkan username.','AMBIGUOUS_MEMBER',rows);}
  return rows;
 }
 case 'foru_list_outlets':contracts[name].parse(input);return db.outlet.findMany({where:{workspace:u.workspace,id:{in:u.outletIds},active:true},select:{id:true,name:true,code:true},orderBy:{name:'asc'}});
 case 'foru_list_stock':return listStock(db,u,contracts[name].parse(input));
 case 'foru_list_stock_requests':return listStockRequests(db,u,contracts[name].parse(input));
 case 'foru_list_tasks':{const q=contracts[name].parse(input),where=taskFilter(u,q);
  const [total,rows]=await db.$transaction([db.activity.count({where}),db.activity.findMany({where,orderBy:[{createdAt:'desc'},{id:'asc'}],take:q.limit,skip:(q.page-1)*q.limit,include:activityInclude})],{isolationLevel:'RepeatableRead'});
  return {total,page:q.page,limit:q.limit,tasks:rows.map(taskData)};
 }
 case 'foru_get_task':case 'foru_list_checklists':case 'foru_list_task_notes':{
  const {task_id}=contracts[name].parse(input);
  return db.$transaction(async tx=>{const a=await getTask(tx,u,task_id);if(name==='foru_list_task_notes')return tx.comment.findMany({where:{activityId:a.id},include:{author:{select:person},mentions:{select:{userId:true}}},orderBy:[{createdAt:'asc'},{id:'asc'}]});
   return {...taskData(a),checklists:stepsData(a)};},{isolationLevel:'RepeatableRead'});
 }
 case 'foru_assign_task':case 'foru_unassign_task':case 'foru_update_task':case 'foru_archive_task':{
  const b=contracts[name].parse(input);
  return db.$transaction(async tx=>updateTask(tx,u,await lockTask(tx,u,b.task_id,b.version),b,name==='foru_assign_task'?'assign':name==='foru_unassign_task'?'unassign':name==='foru_archive_task'?'archive':'edit'));
 }
 case 'foru_add_task_note':{const b=contracts[name].parse(input);return db.$transaction(async tx=>addNote(tx,u,await lockTask(tx,u,b.task_id),b.body));}
 case 'foru_create_checklist':{const b=contracts[name].parse(input);return db.$transaction(async tx=>changeStep(tx,u,await lockTask(tx,u,b.task_id,b.version),'create',b));}
 case 'foru_update_checklist':case 'foru_reopen_checklist':case 'foru_complete_checklist':case 'foru_assign_checklist':case 'foru_delete_checklist':{
  const b=contracts[name].parse(input);return db.$transaction(async tx=>{
   const step=await tx.checklistStep.findFirst({where:{id:b.checklist_id,activity:{AND:[activityScope(u),{type:'TASK',deletedAt:null}]}},select:{activityId:true}});
   ensure(step,404,'Langkah tidak ditemukan.','TASK_NOT_FOUND');const a=await lockTask(tx,u,step.activityId,b.version);
   return changeStep(tx,u,a,name==='foru_reopen_checklist'?'uncheck':name==='foru_complete_checklist'?'check':name==='foru_delete_checklist'?'remove':'edit',b);
  });
 }
 case 'foru_task_summary':case 'foru_member_workload':{
  ensure(u.role!=='STAFF',403,'Laporan tersedia untuk Owner dan Leader.');
  const where=taskFilter(u,contracts[name].parse(input),true),now=new Date(),today=periodRange('today',undefined,undefined,now)!,week=periodRange('week',undefined,undefined,now)!;
  const tasks=await db.activity.findMany({where,select:{id:true,title:true,priority:true,createdAt:true,completedAt:true,status:true,archivedAt:true,dueAt:true,pic:{select:person},members:{select:{user:{select:person}}},steps:{select:{done:true}}}});
  const result={total:tasks.length,to_do:0,in_progress:0,completed:0,overdue:0,due_today:0,due_this_week:0,unassigned:0,checklist_total:0,checklist_completed:0};
  const workload=new Map<string,{user_id:string;name:string;active:number;overdue:number}>();
  for(const t of tasks){const active=!t.archivedAt&&t.status!=='DONE',late=!!(active&&t.dueAt&&t.dueAt<now);
   result[t.status==='OPEN'?'to_do':t.status==='DONE'?'completed':'in_progress']++;
   if(late)result.overdue++;if(active&&t.dueAt){if(t.dueAt>=today.gte&&t.dueAt<today.lt)result.due_today++;if(t.dueAt>=week.gte&&t.dueAt<week.lt)result.due_this_week++;}
   const people=[...(t.pic?[t.pic]:[]),...t.members.map(m=>m.user)];if(!people.length)result.unassigned++;
   for(const p of people){let row=workload.get(p.id);if(!row){row={user_id:p.id,name:p.name,active:0,overdue:0};workload.set(p.id,row);}if(active)row.active++;if(late)row.overdue++;}
   result.checklist_total+=t.steps.length;result.checklist_completed+=t.steps.filter(s=>s.done).length;
  }
  if(name==='foru_member_workload')return [...workload.values()].sort((a,b)=>b.active-a.active||a.name.localeCompare(b.name));
  const rank={URGENT:0,HIGH:1,NORMAL:2,LOW:3},pending=tasks.filter(t=>!t.archivedAt&&t.status!=='DONE');
  const next_tasks=pending.sort((a,b)=>Number(!!(b.dueAt&&b.dueAt<now))-Number(!!(a.dueAt&&a.dueAt<now))||rank[a.priority]-rank[b.priority]||(a.dueAt?.getTime()??Infinity)-(b.dueAt?.getTime()??Infinity)||a.id.localeCompare(b.id)).slice(0,5).map(t=>({task_id:t.id,title:t.title,priority:t.priority,due_date:t.dueAt}));
  const weekly={from:week.gte,to_exclusive:week.lt,created:tasks.filter(t=>t.createdAt>=week.gte&&t.createdAt<week.lt).length,completed:tasks.filter(t=>t.completedAt&&t.completedAt>=week.gte&&t.completedAt<week.lt).length};
  return {...result,weekly,next_tasks,blocked:null,checklist_progress:result.checklist_total?Math.round(result.checklist_completed*10000/result.checklist_total)/100:null,timezone:'Asia/Jakarta'};
 }
 case 'foru_notifications_status':case 'foru_process_notifications':{
  owner(u);if(name==='foru_process_notifications'){const q=contracts[name].parse(input);if(!q.dry_run)return jobs.run(q.source);}else contracts[name].parse(input);
  return {configured:enabled,policy:await policy(db),lastRuns:await db.jobRun.findMany({orderBy:{createdAt:'desc'},take:8})};
 }
 }
}
