import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
import {stat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createJobs} from '../src/push.js';
import {encode64} from '../src/lib/webpush.mjs';
import type {Config} from '../src/config.js';

export async function trashTests(t:TestContext,db:PrismaClient,agent:(name:string)=>ReturnType<typeof request.agent>,origin:string,cfg:Config){
 const make=async(name:string,title:string,extra:object={})=>(await agent(name).post('/team/api/activities').set('Origin',origin).send({type:'TASK',title,outletId:'h',picId:'s2',dueAt:new Date(Date.now()+86400000).toISOString(),...extra}).expect(201)).body.data;
 const remove=(name:string,kind:string,item:any)=>agent(name).delete('/team/api/trash/'+kind+'/'+item.id).set('Origin',origin).send({version:item.version});
 const restore=(name:string,kind:string,item:any)=>agent(name).post('/team/api/trash/'+kind+'/'+item.id+'/restore').set('Origin',origin).send({version:item.version});
 const purge=(kind:string,id:string,version:number)=>agent('o').post('/team/api/trash/'+kind+'/'+id+'/purge').set('Origin',origin).send({version,confirm:true});
 let task:any,photoId:string;
 await t.test('Creator deletes assigned task; trash is scoped and deletion preserves children and audit',async()=>{
  task=await make('s1','UJI hapus tugas sendiri',{checklist:['Periksa alat']});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');photoId=(await agent('s1').post('/team/api/activities/'+task.id+'/attachments').set('Origin',origin).attach('file',png,{filename:'uji-hapus.png',contentType:'image/png'}).expect(201)).body.data.id;
  await agent('s1').post('/team/api/activities/'+task.id+'/comments').set('Origin',origin).send({body:'Catatan sebelum hapus'}).expect(201);
  await agent('s1').delete('/team/api/trash/activity/'+task.id).set('Origin','https://other.test').send({version:task.version}).expect(403);
  await remove('s2','activity',task).expect(403);await remove('s3','activity',task).expect(404);
  const countBefore=await db.activity.count();await remove('s1','activity',task).expect(200);assert.equal(await db.activity.count(),countBefore);
  await agent('s1').get('/team/api/activities/'+task.id).expect(404);await agent('s1').post('/team/api/activities/'+task.id+'/comments').set('Origin',origin).send({body:'Tidak boleh'}).expect(404);
  await agent('s1').get('/team/api/attachments/'+photoId).expect(404);assert.equal(await db.attachment.count({where:{activityId:task.id}}),1);
  assert.equal(await db.comment.count({where:{activityId:task.id}}),1);assert.equal(await db.checklistStep.count({where:{activityId:task.id}}),1);assert.equal(await db.activityLog.count({where:{activityId:task.id,action:'DELETED'}}),1);
  const visible=(await agent('o').get('/team/api/activities?period=all&q=UJI%20hapus%20tugas')).body.data;assert.ok(!visible.some((a:any)=>a.id===task.id));
  const trash=(await agent('s1').get('/team/api/trash').expect(200)).body.data;task=trash.find((a:any)=>a.id===task.id);assert.ok(task?.deletedAt);assert.equal(task.status,'OPEN');
  const colleague=(await agent('s2').get('/team/api/trash').expect(200)).body.data;assert.ok(!colleague.some((a:any)=>a.id===task.id));await agent('s3').get('/team/api/trash?outletId=h').expect(403);
  await restore('s2','activity',task).expect(403);await restore('s3','activity',task).expect(404);
 });
 await t.test('Restore uses current version and active PIC; stale edits and duplicate delete are rejected',async()=>{
  await restore('s1','activity',{...task,version:task.version-1}).expect(409);
  const s2=await db.user.findUniqueOrThrow({where:{id:'s2'}});await db.user.update({where:{id:'s2'},data:{state:'SUSPENDED'}});await restore('o','activity',task).expect(400);await db.user.update({where:{id:'s2'},data:{state:s2.state}});
  await restore('s1','activity',task).expect(200);const restored=(await agent('s1').get('/team/api/activities/'+task.id).expect(200)).body.data;assert.equal(restored.deletedAt,null);assert.equal(restored.status,'OPEN');assert.equal(restored.comments.length,1);assert.equal(restored.steps.length,1);assert.ok(restored.history.some((a:any)=>a.action==='RESTORED'));
  await agent('s1').get('/team/api/attachments/'+photoId).expect('Content-Type',/image\/png/).expect(200);
  const responses=await Promise.all([remove('lead','activity',restored),remove('lead','activity',restored)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  await agent('s2').patch('/team/api/activities/'+task.id+'/status').set('Origin',origin).send({version:restored.version,status:'DONE'}).expect(404);
 });
 await t.test('Deleted purchases release duplicate guards and restore refuses conflicting active purchase',async()=>{
  let purchase=await make('s1','UJI pembelian bisa hapus',{type:'PURCHASE_REQUEST',purchase:{quantity:2,unit:'pcs'}});await remove('s1','activity',purchase).expect(200);purchase=await db.activity.findUniqueOrThrow({where:{id:purchase.id}});assert.equal(purchase.activeDuplicateKey,null);
  const replacement=await make('s1',purchase.title,{type:'PURCHASE_REQUEST',purchase:{quantity:2,unit:'pcs'}});await restore('o','activity',purchase).expect(409);await remove('s1','activity',replacement).expect(200);await restore('o','activity',purchase).expect(200);
 });
 await t.test('Deleted requests leave active/archive/catalog/reports; restore preserves CLOSED and received history',async()=>{
  let r=(await agent('s1').post('/team/api/stock-requests').set('Origin',origin).send({outletId:'h',itemName:'UJI stok tempat sampah',requestedQuantity:2,unit:'pcs'}).expect(201)).body.data;
  const action=async(name:string,path:string,b:object={})=>{r=(await agent(name).post('/team/api/stock-requests/'+r.id+'/'+path).set('Origin',origin).send({version:r.version,...b}).expect(200)).body.data;};
  await action('lead','process',{fulfillmentPicId:'s2'});await action('s2','deliver',{quantity:2});await action('s1','receive',{deliveryId:r.deliveries[0].id,quantity:2,stockInConfirmed:true});await action('s1','close');
  await remove('s2','request',r).expect(403);await remove('s1','request',r).expect(200);const deleted=await db.stockRequest.findUniqueOrThrow({where:{id:r.id}});
  await agent('s1').get('/team/api/stock-requests/'+r.id).expect(404);await agent('s1').post('/team/api/stock-requests/'+r.id+'/close').set('Origin',origin).send({version:deleted.version}).expect(404);
  for(const path of ['stock-requests','stock-requests?archived=true','stock-requests/catalog?outletId=h']){const list=(await agent('o').get('/team/api/'+path).expect(200)).body.data;assert.ok(!list.some((a:any)=>a.id===r.id||a.itemName===r.itemName));}
  const exported=await agent('o').get('/team/api/reports/export?period=all').expect(200);assert.ok(!exported.text.includes(r.itemName));
  await restore('s1','request',deleted).expect(200);const archived=(await agent('s1').get('/team/api/stock-requests?archived=true').expect(200)).body.data;const found=archived.find((a:any)=>a.id===r.id);assert.equal(found.status,'CLOSED');assert.equal(found.receivedQuantity,2);assert.equal(found.deliveries.length,1);
  const detail=(await agent('s1').get('/team/api/stock-requests/'+r.id).expect(200)).body.data;assert.ok(detail.history.some((l:any)=>l.action==='DELETED'));assert.ok(detail.history.some((l:any)=>l.action==='RESTORED'));
  await remove('o','request',detail).expect(200);
  await purge('request',r.id,detail.version+1).expect(200);
  assert.equal(await db.stockDelivery.count({where:{requestId:r.id}}),0);
  assert.equal(await db.stockRequest.count({where:{id:r.id}}),0);
 });
 await t.test('Template deletion preserves task snapshots and supports restore with outlet/workspace isolation',async()=>{
  let template=(await agent('s1').post('/team/api/templates').set('Origin',origin).send({title:'UJI template sampah',category:'equipment',outletIds:['h'],steps:[{label:'Periksa mesin'}]}).expect(201)).body.data;
  await agent('s1').patch('/team/api/templates/'+template.id).set('Origin',origin).send({title:'Tidak boleh tanpa versi',category:'equipment',outletIds:['h'],steps:[{label:'Periksa mesin'}]}).expect(400);
  const snapshot=await make('s1','UJI snapshot tetap ada',{templateId:template.id,templateVersion:template.version});
  await remove('s2','template',template).expect(403);await remove('s1','template',template).expect(200);template=await db.checklistTemplate.findUniqueOrThrow({where:{id:template.id}});
  const list=(await agent('s1').get('/team/api/templates').expect(200)).body.data;assert.ok(!list.some((a:any)=>a.id===template.id));
  await agent('s1').post('/team/api/activities').set('Origin',origin).send({type:'TASK',title:'Tidak boleh dari template sampah',outletId:'h',picId:'s1',dueAt:new Date(Date.now()+86400000).toISOString(),templateId:template.id,templateVersion:template.version}).expect(409);
  const preserved=(await agent('s1').get('/team/api/activities/'+snapshot.id).expect(200)).body.data;assert.equal(preserved.steps[0].label,'Periksa mesin');
  const demo=(await agent('o').get('/team/api/trash').set('x-foru-mode','demo').expect(200)).body.data;assert.ok(!demo.some((a:any)=>a.id===template.id));await agent('o').post('/team/api/trash/template/'+template.id+'/restore').set('Origin',origin).set('x-foru-mode','demo').send({version:template.version}).expect(404);
  await restore('lead','template',template).expect(200);assert.ok((await agent('s1').get('/team/api/templates')).body.data.some((a:any)=>a.id===template.id));
  const current=await db.checklistTemplate.findUniqueOrThrow({where:{id:template.id}});
  await remove('o','template',current).expect(200);
  await purge('template',current.id,current.version+1).expect(200);
  assert.equal((await agent('s1').get('/team/api/activities/'+snapshot.id).expect(200)).body.data.steps[0].label,'Periksa mesin');
 });
 await t.test('Deleted items do not generate reminders or push; trash search/pagination remain scoped',async()=>{
  const overdue=await make('s1','UJI hapus tanpa pengingat',{picId:'s1',dueAt:new Date(Date.now()-86400000).toISOString()});await remove('s1','activity',overdue).expect(200);
  const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const sub=await db.pushSubscription.create({data:{userId:'s1',endpoint:'https://fcm.googleapis.com/fcm/send/trash-test',endpointHash:'trash-test',p256dh:encode64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:randomBytes(16).toString('base64url'),deviceName:'Trash test'}});
  await db.notificationPreference.upsert({where:{userId:'s1'},create:{userId:'s1',pushEnabled:true},update:{pushEnabled:true}});
  const notice=await db.notification.create({data:{workspace:'PILOT',recipientId:'s1',activityId:overdue.id,type:'UPDATE',isTest:true,text:'Suppressed deleted item'}});
  let sent=0;const jobs=createJobs(db,cfg,async()=>true,async()=>{sent++;return new Response(null,{status:201});});await jobs.dispatch();assert.equal(sent,0);assert.equal((await db.pushDelivery.findFirstOrThrow({where:{notificationId:notice.id}})).state,'SUPPRESSED');
  const notifications=(await agent('s1').get('/team/api/notifications').expect(200)).body.data;assert.ok(!notifications.some((n:any)=>n.activityId===overdue.id));assert.equal(await db.notification.count({where:{activityId:overdue.id,type:{in:['DEADLINE','OVERDUE']}}}),0);
  await db.pushSubscription.update({where:{id:sub.id},data:{enabled:false}});await db.notificationPreference.update({where:{userId:'s1'},data:{pushEnabled:false}});
  const filtered=(await agent('s1').get('/team/api/trash?kind=activity&q=UJI%20hapus').expect(200)).body;assert.ok(filtered.meta.total>=2);assert.ok(filtered.data.every((a:any)=>a.kind==='activity'&&a.title.includes('UJI hapus')));
  const summary=(await agent('o').get('/team/api/dashboard/summary?period=all')).body.data;assert.equal(summary.tasks,await db.activity.count({where:{workspace:'PILOT',type:'TASK',archivedAt:null,deletedAt:null,status:{not:'DONE'}}}));
  const outlets=(await agent('o').get('/team/api/outlets').expect(200)).body.data;assert.equal(outlets.find((o:any)=>o.id==='h')._count.activities,await db.activity.count({where:{outletId:'h',deletedAt:null}}));
 });
 await t.test('Purge deletes only the selected task with comments, history and attachment file',async()=>{
  const row=await db.activity.findUniqueOrThrow({where:{id:task.id}});
  const photo=await db.attachment.findUniqueOrThrow({where:{id:photoId}});
  const file=join(cfg.dataDir,'attachments',photo.storageKey);
  assert.ok((await stat(file)).isFile());
  await agent('o').post('/team/api/trash/activity/'+row.id+'/purge').set('Origin',origin).set('x-foru-mode','demo').send({version:row.version,confirm:true}).expect(404);
  await purge('activity',row.id,row.version).expect(200);
  await assert.rejects(stat(file),{code:'ENOENT'});
  const where={activityId:row.id};
  assert.deepEqual(await Promise.all([db.activityLog.count({where}),db.comment.count({where}),db.checklistStep.count({where}),db.notification.count({where}),db.attachment.count({where})]),[0,0,0,0,0]);
  assert.equal(await db.adminLog.count({where:{targetId:row.id,action:'ACTIVITY_PURGED'}}),1);
 });
}
