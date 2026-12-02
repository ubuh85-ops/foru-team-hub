import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
export async function stockRequestTests(t:TestContext,db:PrismaClient,agent:(name:string)=>ReturnType<typeof request.agent>,origin:string){
 const body={outletId:'h',itemName:'Susu UHT request',requestedQuantity:12,unit:'pcs',priority:'URGENT',notes:'Kebutuhan shift sore'};
 let row:any;
 const action=(name:string,path:string,b:unknown)=>agent(name).post('/team/api/stock-requests/'+row.id+'/'+path).set('Origin',origin).send(b);
 await t.test('Stock request creates under outlet scope, retains outlet PIC, notifies Leader and supports edit/search',async()=>{
  await agent('s1').post('/team/api/stock-requests').set('Origin',origin).send({...body,outletId:'b'}).expect(403);
  await agent('s1').post('/team/api/stock-requests').set('Origin',origin).send({...body,requestedQuantity:0}).expect(400);
  await agent('s1').post('/team/api/stock-requests').set('Origin',origin).send({...body,priority:'HIGH'}).expect(400);
  row=(await agent('s1').post('/team/api/stock-requests').set('Origin',origin).send({...body,requesterId:'s3',status:'CLOSED'}).expect(201)).body.data;
  assert.equal(row.status,'OPEN');assert.equal(row.requesterId,'s1');assert.equal(row.fulfillmentPicId,null);assert.match(row.number,/^REQ-\d+$/);
  assert.ok(await db.notification.findFirst({where:{stockRequestId:row.id,recipientId:'lead',type:'ASSIGNMENT'}}));
  await agent('s3').get('/team/api/stock-requests/'+row.id).expect(404);await agent('lead').get('/team/api/stock-requests?outletId=b').expect(403);
  const updated=await agent('s1').patch('/team/api/stock-requests/'+row.id).set('Origin',origin).send({...body,version:row.version,itemName:'Susu UHT untuk outlet'}).expect(200);row=updated.body.data;
  const byNumber=(await agent('s1').get('/team/api/stock-requests?q='+row.number)).body;assert.equal(byNumber.meta.total,1);assert.equal(byNumber.data[0].id,row.id);
  const names=(await agent('s1').get('/team/api/stock-requests/catalog?outletId=h')).body.data;assert.ok(names.some((n:any)=>n.itemName===row.itemName));
  const notices=(await agent('lead').get('/team/api/notifications')).body.data;assert.ok(notices.some((n:any)=>n.stockRequestId===row.id));
 });
 await t.test('Only Leader assigns eligible fulfillment PIC; only assigned PIC delivers; version prevents duplicate shipment',async()=>{
  await action('s1','assign',{version:row.version,fulfillmentPicId:'s2'}).expect(403);
  await action('lead','assign',{version:row.version,fulfillmentPicId:'s3'}).expect(400);
  row=(await action('lead','assign',{version:row.version,fulfillmentPicId:'s2'}).expect(200)).body.data;assert.equal(row.requesterId,'s1');assert.equal(row.fulfillmentPicId,'s2');
  await action('s1','process',{version:row.version}).expect(403);
  row=(await action('s2','process',{version:row.version}).expect(200)).body.data;assert.equal(row.status,'PROCESSING');
  await agent('s1').patch('/team/api/stock-requests/'+row.id).set('Origin',origin).send({...body,version:row.version}).expect(403);
  await action('o','deliver',{version:row.version,quantity:8}).expect(403);await action('s1','close',{version:row.version}).expect(409);
  const responses=await Promise.all([action('s2','deliver',{version:row.version,quantity:8}),action('s2','deliver',{version:row.version,quantity:8})]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);row=responses.find(r=>r.status===200)!.body.data;assert.equal(row.deliveries.length,1);assert.equal(row.status,'DELIVERED');
  await action('lead','assign',{version:row.version,fulfillmentPicId:'o'}).expect(409);
  assert.ok(await db.notification.findFirst({where:{stockRequestId:row.id,recipientId:'s1',text:{contains:'dikirim'}}}));
 });
 let firstPayload:any;
 await t.test('Manual stock-in confirmation is mandatory, atomic and idempotent under concurrent receipt',async()=>{
  firstPayload={version:row.version,deliveryId:row.deliveries[0].id,quantity:6,stockInConfirmed:true,stockInReference:'Buku stok shift A'};
  await action('s1','receive',{...firstPayload,stockInConfirmed:false}).expect(400);
  await action('lead','receive',firstPayload).expect(403);await action('s2','receive',firstPayload).expect(403);
  await action('s1','receive',{...firstPayload,quantity:9}).expect(400);
  const responses=await Promise.all([action('s1','receive',firstPayload),action('s1','receive',firstPayload)]);assert.ok(responses.every(r=>r.status===200));assert.equal(responses.filter(r=>r.body.duplicate).length,1);row=responses[0].body.data;
  assert.equal(row.status,'RECEIVED');assert.equal(row.receivedQuantity,6);assert.equal(row.remainingQuantity,6);assert.equal(row.canClose,false);
  assert.ok(row.deliveries[0].stockInRecordedAt);assert.equal(row.deliveries[0].stockInReference,'Buku stok shift A');
  assert.equal(await db.stockRequestLog.count({where:{requestId:row.id,action:'RECEIVED'}}),1);
  await action('s1','receive',{...firstPayload,quantity:7}).expect(409);await action('s1','close',{version:row.version}).expect(409);
 });
 await t.test('Partial fulfillment keeps remaining quantity open; only outlet PIC closes after all confirmations',async()=>{
  await action('s2','deliver',{version:row.version,quantity:7}).expect(400);
  row=(await action('s2','deliver',{version:row.version,quantity:6}).expect(200)).body.data;const d=row.deliveries.at(-1);
  row=(await action('s1','receive',{version:row.version,deliveryId:d.id,quantity:6,stockInConfirmed:true}).expect(200)).body.data;
  assert.equal(row.receivedQuantity,12);assert.equal(row.remainingQuantity,0);assert.equal(row.deliveredQuantity,14);assert.equal(row.canClose,true);
  await action('lead','close',{version:row.version}).expect(403);await action('o','close',{version:row.version}).expect(403);await action('s2','close',{version:row.version}).expect(403);
  row=(await action('s1','close',{version:row.version}).expect(200)).body.data;assert.equal(row.status,'CLOSED');assert.ok(row.closedAt);assert.equal(row.deliveries.length,2);
  await action('s2','deliver',{version:row.version,quantity:1}).expect(403);
  const again=await action('s1','receive',firstPayload).expect(200);assert.equal(again.body.duplicate,true);assert.equal(again.body.data.status,'CLOSED');assert.equal(await db.stockRequestLog.count({where:{requestId:row.id,action:'RECEIVED'}}),2);
  const detail=(await agent('s2').get('/team/api/stock-requests/'+row.id)).body.data;assert.ok(detail.history.some((l:any)=>l.action==='CLOSED'));assert.ok(detail.history.every((l:any)=>!['APPROVED','REJECTED'].includes(l.action)));
 });
 await t.test('Closed requests leave active lists and remain in scoped archive with history',async()=>{
  const recent=(await agent('o').get('/team/api/dashboard/recent?period=all').expect(200)).body.data;assert.ok(recent.length>0);assert.ok(recent.every((r:any)=>r.status!=='DONE'&&r.status!=='CLOSED'));
  const active=(await agent('s1').get('/team/api/stock-requests').expect(200)).body;assert.ok(active.data.every((r:any)=>r.status!=='CLOSED'));assert.equal(active.counts.CLOSED,0);assert.ok(!active.data.some((r:any)=>r.id===row.id));
  const wrongFilter=(await agent('s1').get('/team/api/stock-requests?status=CLOSED').expect(200)).body;assert.equal(wrongFilter.meta.total,0);
  const archive=(await agent('s1').get('/team/api/stock-requests?archived=true').expect(200)).body;assert.equal(archive.meta.total,1);assert.equal(archive.data[0].id,row.id);assert.equal(archive.counts.CLOSED,1);assert.ok(archive.data.every((r:any)=>r.status==='CLOSED'));
  const other=(await agent('s3').get('/team/api/stock-requests?archived=true').expect(200)).body;assert.equal(other.meta.total,0);await agent('s3').get('/team/api/stock-requests?archived=true&outletId=h').expect(403);
  const demo=(await agent('o').get('/team/api/stock-requests?archived=true').set('x-foru-mode','demo').expect(200)).body;assert.equal(demo.meta.total,1);assert.ok(demo.data.every((r:any)=>r.workspace==='DEMO'&&r.status==='CLOSED'));
  const detail=(await agent('s1').get('/team/api/stock-requests/'+row.id).expect(200)).body.data;assert.ok(detail.history.some((l:any)=>l.action==='CLOSED'));assert.equal(detail.deliveries.length,2);
 });
 await t.test('Owner fallback, demo isolation, scoped filters and missing stock-in closure guard',async()=>{
  const b=(await agent('s3').post('/team/api/stock-requests').set('Origin',origin).send({...body,outletId:'b'}).expect(201)).body.data;assert.ok(await db.notification.findFirst({where:{stockRequestId:b.id,recipientId:'o'}}));
  const list=(await agent('s1').get('/team/api/stock-requests?archived=true&status=CLOSED&outletId=h')).body;assert.equal(list.data.length,1);assert.equal(list.counts.CLOSED,1);
  const demo=(await agent('o').get('/team/api/stock-requests').set('x-foru-mode','demo')).body;assert.equal(demo.meta.total,4);assert.ok(demo.data.every((r:any)=>r.number.startsWith('DEMO-REQ-')));await agent('o').get('/team/api/stock-requests/'+row.id).set('x-foru-mode','demo').expect(404);
  const fake=await db.stockRequest.create({data:{workspace:'PILOT',outletId:'h',requesterId:'s1',itemName:'Manual guard test',unit:'pcs',requestedQuantity:1,status:'RECEIVED',deliveries:{create:{deliveredQuantity:1,deliveredById:'s2',receivedQuantity:1}}}});
  await agent('s1').post('/team/api/stock-requests/'+fake.id+'/close').set('Origin',origin).send({version:1}).expect(409);
  const summary=(await agent('o').get('/team/api/dashboard/summary?period=all')).body.data;assert.equal(summary.stock,await db.activity.count({where:{workspace:'PILOT',type:'STOCK_ALERT',status:{not:'DONE'}}})+await db.stockRequest.count({where:{workspace:'PILOT',status:{not:'CLOSED'}}}));assert.equal(summary.done,await db.activity.count({where:{workspace:'PILOT',status:'DONE'}})+await db.stockRequest.count({where:{workspace:'PILOT',status:'CLOSED'}}));
  const exported=await agent('o').get('/team/api/reports/export?period=all').expect(200);assert.ok(exported.text.includes(row.number));assert.ok(exported.text.includes('STOCK_REQUEST'));
  const s3=await db.user.findUniqueOrThrow({where:{id:'s3'}});await agent('o').patch('/team/api/users/s3').set('Origin',origin).send({name:s3.name,username:'staffthree',role:'STAFF',state:'SUSPENDED',outletIds:['b'],version:s3.version}).expect(409);
 });
}
