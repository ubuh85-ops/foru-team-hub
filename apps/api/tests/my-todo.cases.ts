import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';

export async function myTodoTests(t:TestContext,db:PrismaClient,agent:(name:string)=>ReturnType<typeof request.agent>,origin:string){
 await t.test('My To Do combines assigned modules, deduplicates roles and keeps archive and privacy scoped',async()=>{
  const create=async(body:object)=>(await agent('o').post('/team/api/activities').set('Origin',origin).send({type:'TASK',title:'UJI personal todo',outletId:'h',picId:'s1',dueAt:new Date(Date.now()+86400000).toISOString(),...body}).expect(201)).body.data;
  const task=await create({memberIds:['s2'],checklist:['UJI langkah saya']});
  await db.checklistStep.updateMany({where:{activityId:task.id},data:{picId:'s2'}});
  const purchase=await create({type:'PURCHASE_REQUEST',title:'UJI personal pembelian',purchase:{quantity:1,unit:'pcs'}});
  const alert=await create({type:'STOCK_ALERT',title:'UJI personal laporan',stock:{currentStock:0,unit:'pcs',condition:'OUT'}});
  const unrelated=await create({picId:'s2',title:'UJI personal bukan saya'});
  const privateTask=await create({outletId:null,picId:'s3',title:'UJI personal privat'});
  const req=(await agent('s1').post('/team/api/stock-requests').set('Origin',origin).send({outletId:'h',itemName:'UJI personal kebutuhan',requestedQuantity:1,unit:'pcs'}).expect(201)).body.data;
  await agent('lead').post('/team/api/stock-requests/'+req.id+'/assign').set('Origin',origin).send({version:req.version,fulfillmentPicId:'s2'}).expect(200);
  const list=async(name:string,query='')=>(await agent(name).get('/team/api/my-todo?q=UJI%20personal'+query).expect(200)).body;
  const mine=await list('s1');assert.deepEqual(new Set(mine.data.map((r:any)=>r.id)),new Set([task.id,purchase.id,alert.id,req.id]));
  assert.ok(!mine.data.some((r:any)=>[unrelated.id,privateTask.id].includes(r.id)));
  const other=await list('s2');assert.ok(other.data.some((r:any)=>r.id===req.id&&r.assignment==='PIC pemenuhan'));assert.equal(other.data.filter((r:any)=>r.id===task.id).length,1);assert.equal(other.data.find((r:any)=>r.id===task.id).steps.length,1);
  const checklist=(await agent('s2').get('/team/api/my-todo?kind=CHECKLIST&q=UJI%20langkah').expect(200)).body;assert.equal(checklist.meta.total,1);assert.equal(checklist.data[0].id,task.id);
  assert.equal((await list('s1','&kind=STOCK_REQUEST')).meta.total,1);
  assert.equal((await list('s1','&outletId=__general__')).meta.total,0);
  await agent('s1').get('/team/api/my-todo?outletId=b').expect(403);
  await db.activity.update({where:{id:purchase.id},data:{status:'DONE'}});
  await db.stockRequest.update({where:{id:req.id},data:{status:'CLOSED'}});
  const active=await list('s1');assert.deepEqual(new Set(active.data.map((r:any)=>r.id)),new Set([task.id,alert.id]));
  const archive=await list('s1','&archived=true');assert.deepEqual(new Set(archive.data.map((r:any)=>r.id)),new Set([purchase.id,req.id]));
  await db.activity.update({where:{id:alert.id},data:{deletedAt:new Date()}});
  assert.equal((await list('s1')).meta.total,1);
  const demo=(await agent('o').get('/team/api/my-todo?q=UJI%20personal').set('x-foru-mode','demo').expect(200)).body;assert.equal(demo.meta.total,0);
 });
}
