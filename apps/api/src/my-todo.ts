import {Router} from 'express';
import {Prisma,PrismaClient} from '@prisma/client';
import {z} from 'zod';
import {actor} from './auth.js';
import {asyncRoute,ensure} from './errors.js';
import {activityScope,scoped} from './permissions.js';
import {id} from './validation.js';
import {requestNumber} from './stock-requests.js';

export function myTodoRoutes(db:PrismaClient){
 const r=Router();
 r.get('/',asyncRoute(async(req,res)=>{
  const u=actor(req),q=z.object({q:z.string().trim().max(100).default(''),outletId:id.optional(),kind:z.enum(['TASK','STOCK_ALERT','PURCHASE_REQUEST','STOCK_REQUEST','CHECKLIST']).optional(),archived:z.enum(['true','false']).default('false'),page:z.coerce.number().int().min(1).max(100).default(1)}).parse(req.query);
  if(q.outletId&&q.outletId!=='__general__')ensure(u.outletIds.includes(q.outletId),403,'Outlet berada di luar akses Anda.');
  const archived=q.archived==='true',pageSize=20,take=q.page*pageSize;
  const assignedStep:Prisma.ChecklistStepWhereInput={OR:[{picId:u.id},{assignees:{some:{userId:u.id}}}]};
  const aw:Prisma.ActivityWhereInput={AND:[activityScope(u),{deletedAt:null},
   archived?{OR:[{status:'DONE'},{archivedAt:{not:null}}]}:{status:{not:'DONE'},archivedAt:null},
   q.kind==='CHECKLIST'?{steps:{some:assignedStep}}:{OR:[{picId:u.id},{members:{some:{userId:u.id}}},{steps:{some:assignedStep}}]},
   ...(q.kind&&q.kind!=='CHECKLIST'?[{type:q.kind==='STOCK_REQUEST'?'TASK' as const:q.kind}]:[]),
   ...(q.outletId?[{outletId:q.outletId==='__general__'?null:q.outletId}]:[]),
   ...(q.q?[{OR:[{title:{contains:q.q,mode:'insensitive' as const}},{steps:{some:{...assignedStep,label:{contains:q.q,mode:'insensitive' as const}}}}]}]:[])]};
  const rw:Prisma.StockRequestWhereInput={...scoped(u),deletedAt:null,status:archived?'CLOSED':{not:'CLOSED'},AND:[{OR:[{requesterId:u.id},{fulfillmentPicId:u.id}]}],...(q.outletId?{outletId:q.outletId}:{}),...(q.q?{itemName:{contains:q.q,mode:'insensitive'}}:{})};
  const activityEnabled=q.kind!=='STOCK_REQUEST',requestEnabled=(!q.kind||q.kind==='STOCK_REQUEST')&&q.outletId!=='__general__';
  const result=await db.$transaction(async tx=>{
   const activities=activityEnabled?await tx.activity.findMany({where:aw,select:{id:true,title:true,type:true,status:true,priority:true,dueAt:true,updatedAt:true,picId:true,outlet:{select:{name:true}},steps:{where:assignedStep,select:{id:true,label:true,done:true},orderBy:{position:'asc'}}},orderBy:[{updatedAt:'desc'},{id:'asc'}],take}):[];
   const requests=requestEnabled?await tx.stockRequest.findMany({where:rw,select:{id:true,itemName:true,workspace:true,sequence:true,status:true,priority:true,updatedAt:true,requesterId:true,fulfillmentPicId:true,requestedQuantity:true,unit:true,outlet:{select:{name:true}}},orderBy:[{updatedAt:'desc'},{id:'asc'}],take}):[];
   const total=(activityEnabled?await tx.activity.count({where:aw}):0)+(requestEnabled?await tx.stockRequest.count({where:rw}):0);
   const data=[...activities.map(a=>({id:a.id,title:a.title,kind:a.type,status:a.status,priority:a.priority,dueAt:a.dueAt,updatedAt:a.updatedAt,outlet:a.outlet?.name||'Umum',assignment:a.picId===u.id?'PIC utama':a.steps.length?'PIC checklist':'Anggota',steps:a.steps,quantity:null})),...requests.map(a=>({id:a.id,title:a.itemName,kind:'STOCK_REQUEST',status:a.status,priority:a.priority,dueAt:null,updatedAt:a.updatedAt,outlet:a.outlet.name,assignment:[...(a.fulfillmentPicId===u.id?['PIC pemenuhan']:[]),...(a.requesterId===u.id?['PIC outlet']:[])].join(' · '),steps:[],quantity:requestNumber(a)+' · '+a.requestedQuantity+' '+a.unit}))].sort((a,b)=>b.updatedAt.getTime()-a.updatedAt.getTime()||a.id.localeCompare(b.id)).slice((q.page-1)*pageSize,take);
   return {data,meta:{total,page:q.page,pageSize,pages:Math.max(1,Math.ceil(total/pageSize))}};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
  res.json(result);
 }));
 return r;
}
