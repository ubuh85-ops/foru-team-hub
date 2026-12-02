import type {Prisma,PrismaClient} from '@prisma/client';
import type {z} from 'zod';
import {ensure} from './errors.js';
import type {listStockInput,listStockRequestsInput} from './mcp-contracts.js';
import {scoped} from './permissions.js';
import {requestNumber,totals} from './stock-requests.js';
import type {Actor} from './types.js';

const activeAlerts:Prisma.ActivityWhereInput={archivedAt:null,status:{in:['OPEN','IN_PROGRESS']}};
type StockFilter=z.infer<typeof listStockInput>;
const stockFilters:Record<StockFilter['status'],Prisma.ActivityWhereInput>={
 ALL:{},
 ACTIVE:activeAlerts,
 OUT_OF_STOCK:{...activeAlerts,stock:{is:{condition:'OUT'}}},
 LOW_STOCK:{...activeAlerts,stock:{is:{condition:'LOW'}}},
 PENDING:{archivedAt:null,status:'OPEN'},
 RESOLVED:{status:'DONE'}
};

function outletScope(u:Actor,outletId?:string){
 if(outletId!==undefined)ensure(u.outletIds.includes(outletId),403,'Outlet di luar akses Anda.');
 const scope=scoped(u);
 return {...scope,outletId:outletId??scope.outletId,outlet:{workspace:u.workspace}};
}

export async function listStock(db:PrismaClient,u:Actor,q:StockFilter){
 const where:Prisma.ActivityWhereInput={
  ...outletScope(u,q.outlet_id),type:'STOCK_ALERT',deletedAt:null,...stockFilters[q.status],
  ...(q.keyword?{OR:[{title:{contains:q.keyword,mode:'insensitive'}},{description:{contains:q.keyword,mode:'insensitive'}}]}:{})
 };
 const {groups,outlets,rows}=await db.$transaction(async tx=>{
  const groups=await tx.activity.groupBy({by:['outletId'],where,_count:{_all:true}});
  const outlets=await tx.outlet.findMany({
   where:{workspace:u.workspace,id:q.outlet_id??{in:u.outletIds}},
   select:{id:true,name:true},orderBy:[{name:'asc'},{id:'asc'}]
  });
  const rows=await tx.activity.findMany({
   where,skip:(q.page-1)*q.limit,take:q.limit,orderBy:[{updatedAt:'desc'},{id:'asc'}],
   select:{
    id:true,title:true,outletId:true,status:true,priority:true,updatedAt:true,archivedAt:true,
    pic:{select:{name:true}},stock:{select:{currentStock:true,minimumStock:true,unit:true,condition:true}}
   }
  });
  return {groups,outlets,rows};
 },{isolationLevel:'RepeatableRead'});
 const counts=new Map(groups.map(row=>[row.outletId,row._count._all]));
 const names=new Map(outlets.map(outlet=>[outlet.id,outlet.name]));
 return {
  total:groups.reduce((total,row)=>total+row._count._all,0),page:q.page,limit:q.limit,
  counts_by_outlet:outlets.map(outlet=>({outlet_id:outlet.id,outlet_name:outlet.name,total:counts.get(outlet.id)??0})),
  items:rows.map(row=>({
   id:row.id,item_name:row.title,outlet_id:row.outletId,outlet_name:names.get(row.outletId??'')??null,
   quantity:row.stock?.currentStock?.toString()??null,minimum_stock:row.stock?.minimumStock?.toString()??null,
   unit:row.stock?.unit??null,condition:row.stock?.condition??null,status:row.status,
   priority:row.priority,pic_name:row.pic?.name??null,updated_at:row.updatedAt.toISOString(),
   archived_at:row.archivedAt?.toISOString()??null
  }))
 };
}

export async function listStockRequests(db:PrismaClient,u:Actor,q:z.infer<typeof listStockRequestsInput>){
 const where:Prisma.StockRequestWhereInput={
  ...outletScope(u,q.outlet_id),deletedAt:null,status:q.status??{not:'CLOSED'},
  ...(q.priority?{priority:q.priority}:{})
 };
 const [total,rows]=await db.$transaction([
  db.stockRequest.count({where}),
  db.stockRequest.findMany({
   where,skip:(q.page-1)*q.limit,take:q.limit,orderBy:[{createdAt:'desc'},{id:'asc'}],
   select:{
    id:true,workspace:true,sequence:true,itemName:true,outletId:true,requestedQuantity:true,
    unit:true,status:true,priority:true,createdAt:true,notes:true,outlet:{select:{name:true}},
    requester:{select:{name:true}},fulfillmentPic:{select:{name:true}},
    deliveries:{select:{stockInRecordedAt:true,receivedQuantity:true,deliveredQuantity:true}}
   }
  })
 ],{isolationLevel:'RepeatableRead'});
 return {
  total,page:q.page,limit:q.limit,
  items:rows.map(row=>({
   id:row.id,request_number:requestNumber(row),item_name:row.itemName,outlet_id:row.outletId,outlet_name:row.outlet.name,
   quantity:row.requestedQuantity.toString(),remaining_quantity:totals(row).remainingQuantity,
   unit:row.unit,status:row.status,priority:row.priority,outlet_pic_name:row.requester.name,
   purchase_pic_name:row.fulfillmentPic?.name??null,requested_at:row.createdAt.toISOString(),
   needed_at:null,notes:row.notes
  }))
 };
}
