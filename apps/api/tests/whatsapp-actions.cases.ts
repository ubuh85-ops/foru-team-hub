import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
import {createApp} from '../src/app.js';
import type {Config} from '../src/config.js';
import type {PosClient} from '../src/types.js';
import {loadWhatsAppConfig} from '../src/whatsapp/config.js';
import type {WhatsAppProvider,Submission} from '../src/whatsapp/provider.js';
import {recordMention,recordStockRequest,recordChecklistAssignment} from '../src/whatsapp/outbox.js';
import {asActor} from '../src/permissions.js';
import {createTask,getTask,updateTask,changeStep} from '../src/mcp-task-service.js';
import {addNote} from '../src/activities.js';

export async function whatsappActionTests(t:TestContext,db:PrismaClient,cfg:Config,pos:PosClient,origin:string){
 const settings=loadWhatsAppConfig(cfg.publicUrl,{WHATSAPP_NOTIFICATION_ENABLED:'true'});
 const calls:{to:string;message:string;key:string}[]=[];
 let result:Submission={status:'SENT',messageId:'mock-actions',response:{providerAccepted:true}};
 const provider:WhatsAppProvider={send:async input=>{calls.push(input);return result;},health:async()=>({reachable:true,channelReady:true})};
 const {app,whatsapp}=createApp(db,{...cfg,whatsapp:settings},{pos,jobsEnabled:false,whatsappProvider:provider});
 const users=new Map<string,ReturnType<typeof request.agent>>();
 for(const name of ['o','lead','s1','s2','s3']){
  const agent=request.agent(app);await agent.post('/team/api/auth/login').set('Origin',origin).send({username:name,password:'test-only'}).expect(200);users.set(name,agent);
  await db.user.update({where:{id:name},data:{whatsappNumber:'+6281234567890'}});
  await db.notificationPreference.upsert({where:{userId:name},create:{userId:name,commentsEnabled:true},update:{commentsEnabled:true}});
 }
 const o=users.get('o')!,s1=users.get('s1')!,s2=users.get('s2')!,leader=users.get('lead')!;
 const u=(await asActor(db,'o'))!;
 const send=(a:ReturnType<typeof request.agent>,path:string,body:object)=>a.post('/team/api/'+path).set('Origin',origin).send(body);
 const base={type:'TASK',title:'DEMO phase 2',outletId:'h',picId:'s1',memberIds:[],description:'Synthetic only',dueAt:null};
 const create=async(input:object={})=>(await send(o,'activities',{...base,...input}).expect(201)).body.data;
 const edit=async(a:any,input:object={})=>(await o.patch('/team/api/activities/'+a.id).set('Origin',origin).send({...base,...input,version:a.version}).expect(200)).body.data;
 const rows=(taskId:string)=>db.whatsAppNotification.findMany({where:{taskId},orderBy:[{createdAt:'asc'},{id:'asc'}]});
 const stockRows=(stockRequestId:string)=>db.whatsAppNotification.findMany({where:{stockRequestId},orderBy:{createdAt:'asc'}});
 const drain=async()=>{for(let i=0;i<8;i++){await whatsapp.dispatch();if(!await db.whatsAppNotification.count({where:{status:'PENDING'}}))break;}};
 const requestBody={outletId:'h',itemName:'DEMO Susu',requestedQuantity:12,unit:'pcs',priority:'URGENT',notes:'Synthetic request'};
 const createRequest=async()=>(await send(s1,'stock-requests',requestBody).expect(201)).body.data;
 const act=async(a:ReturnType<typeof request.agent>,r:any,action:string,input:object={})=>(await send(a,'stock-requests/'+r.id+'/'+action,{version:r.version,...input}).expect(200)).body.data;

 await t.test('New categories default off, remain Owner-only, and legacy settings updates preserve new toggles',async()=>{
  const p=(await o.get('/team/api/whatsapp/settings').expect(200)).body.data;
  assert.equal(p.assignmentEnabled,false);assert.equal(p.mentionEnabled,false);assert.equal(p.stockRequestEnabled,false);
  for(const a of [s1,leader])await a.put('/team/api/whatsapp/settings').set('Origin',origin).send({enabled:true,newTaskEnabled:true,assignmentEnabled:true,version:p.version}).expect(403);
  await o.put('/team/api/whatsapp/settings').set('Origin',origin).send({enabled:true,newTaskEnabled:true,assignmentEnabled:true,mentionEnabled:true,stockRequestEnabled:true,version:p.version}).expect(200);
  const latest=(await o.get('/team/api/whatsapp/settings')).body.data;
  await o.put('/team/api/whatsapp/settings').set('Origin',origin).send({enabled:true,newTaskEnabled:true,version:latest.version}).expect(200);
  const saved=(await o.get('/team/api/whatsapp/settings')).body.data;assert.equal(saved.mentionEnabled,true);assert.equal(saved.assignmentEnabled,true);assert.equal(saved.stockRequestEnabled,true);
  await drain();
 });
 await t.test('Only newly assigned activity recipients are notified; unchanged edits send nothing; reassignment can recur',async()=>{
  let a=await create({memberIds:['s2']});await drain();assert.equal((await rows(a.id)).length,2);
  a=await edit(a,{memberIds:['s2','lead']});await drain();let r=await rows(a.id);assert.equal(r.length,3);assert.equal(r[2].recipientId,'lead');assert.equal(r[2].eventType,'ACTIVITY_ASSIGNED');assert.match(r[2].message,/item=/);
  const before=calls.length;a=await edit(a,{title:'Unrelated title',memberIds:['s2','lead']});await drain();assert.equal(calls.length,before);
  a=await edit(a,{memberIds:['s2']});a=await edit(a,{memberIds:['s2','lead']});await drain();r=await rows(a.id);assert.equal(r.filter(n=>n.recipientId==='lead'&&n.status==='SENT').length,2);
 });
 await t.test('Assigned legacy stock alerts and purchases also notify and link to their actual details',async()=>{
  for(const type of ['STOCK_ALERT','PURCHASE_REQUEST']){
   const a=await create({type,title:'DEMO '+type,dueAt:'2026-12-03T10:00:00Z',...(type==='STOCK_ALERT'?{stock:{currentStock:0,unit:'pcs',condition:'OUT'}}:{purchase:{quantity:2,unit:'pcs'}})});
   await drain();const r=(await rows(a.id))[0];assert.equal(r.status,'SENT');assert.equal(r.eventType,'ACTIVITY_ASSIGNED');assert.ok(r.message.includes('item='+a.id));assert.match(r.message,/WIB/);
  }
 });
 await t.test('Web checklist assignment queues per step and recipient, and saving unchanged steps does not resend',async()=>{
  let a=await create({memberIds:['s2'],checklist:['Cek bahan']});await drain();
  const body=(picId:string)=>({version:a.version,steps:a.steps.map((s:any)=>({id:s.id,label:s.label,done:false,note:'',picId}))});
  a=(await o.put('/team/api/activities/'+a.id+'/checklist').set('Origin',origin).send(body('s2')).expect(200)).body.data;
  await db.$transaction(tx=>recordChecklistAssignment(tx,a.id,a.steps[0].id,[]));await drain();
  const r=(await rows(a.id)).filter(n=>n.eventType==='CHECKLIST_ASSIGNED');assert.equal(r.length,1);assert.equal(r[0].recipientId,'s2');assert.match(r[0].message,/Cek bahan/);
  const before=calls.length;await o.put('/team/api/activities/'+a.id+'/checklist').set('Origin',origin).send(body('s2')).expect(200);await drain();assert.equal(calls.length,before);
 });
 await t.test('MCP assignment and multi-person checklist changes use the same queue',async()=>{
  const a=await createTask(db,u,'phase2-mcp',{title:'DEMO plugin',assigned_user_ids:['s1','s2']});await drain();
  await db.$transaction(async tx=>updateTask(tx,u,await getTask(tx,u,a.task_id),{task_id:a.task_id,assigned_user_ids:['lead']},'assign'));await drain();
  const step=await db.$transaction(async tx=>changeStep(tx,u,await getTask(tx,u,a.task_id),'create',{title:'Cek barang plugin',assigned_user_ids:['s1','s2']}));await drain();
  const r=(await rows(a.task_id)).filter(n=>n.eventType==='CHECKLIST_ASSIGNED');assert.equal(r.length,2);assert.ok(r.every(n=>n.stepId===step.checklist_id&&n.status==='SENT'));
 });
 await t.test('Web and MCP mentions notify each mentioned user once per comment; self mentions and normal comments send no WA',async()=>{
  const a=await create({memberIds:['s2']});await drain();
  const comment=(await send(o,'activities/'+a.id+'/comments',{body:'@s1 @s1 @s2 @o siapkan bahan'}).expect(201)).body.data;
  await db.$transaction(tx=>recordMention(tx,a.id,comment.id,u,['s1','s2','o']));await drain();
  const r=(await rows(a.id)).filter(n=>n.eventType==='MENTION');assert.equal(r.length,2);assert.ok(r.every(n=>n.status==='SENT'&&n.message.includes('item='+a.id)&&n.message.includes('@s1')));
  const before=calls.length;await send(o,'activities/'+a.id+'/comments',{body:'Komentar biasa'}).expect(201);await drain();assert.equal(calls.length,before);
  await db.$transaction(async tx=>addNote(tx,u,await getTask(tx,u,a.id),'@s2 catatan plugin'));await drain();assert.equal(calls.length,before+1);
  const general=await create({outletId:null,memberIds:[]});await drain();await send(o,'activities/'+general.id+'/comments',{body:'@s3 tanpa akses'}).expect(400);
 });
 await t.test('Pending mentions and checklist messages are skipped when recipient loses access or assignment',async()=>{
  const a=await create({outletId:null,memberIds:['s2']});await drain();
  await send(o,'activities/'+a.id+'/comments',{body:'@s2 cek'}).expect(201);await db.activityMember.deleteMany({where:{activityId:a.id,userId:'s2'}});await drain();
  assert.equal((await rows(a.id)).find(n=>n.eventType==='MENTION')!.status,'SKIPPED');
  const b=await create({memberIds:['s2']});await drain();
  const step=await db.$transaction(async tx=>changeStep(tx,u,await getTask(tx,u,b.id),'create',{title:'Cek',assigned_user_ids:['s2']}));
  await db.checklistStep.update({where:{id:step.checklist_id},data:{picId:null}});await drain();assert.equal((await rows(b.id)).find(n=>n.eventType==='CHECKLIST_ASSIGNED')!.lastError,'RECIPIENT_UNASSIGNED');
 });
 await t.test('Stock request lifecycle targets Leader, fulfillment PIC and outlet PIC with direct links and partial balances',async()=>{
  let r=await createRequest();await db.$transaction(tx=>recordStockRequest(tx,r.id,'STOCK_REQUEST_CREATED',['lead']));await drain();
  let q=await stockRows(r.id);assert.equal(q.length,1);assert.equal(q[0].recipientId,'lead');assert.equal(q[0].status,'SENT');assert.ok(q[0].message.includes('request='+r.id));
  r=await act(leader,r,'assign',{fulfillmentPicId:'s2'});await drain();
  const before=calls.length;r=await act(leader,r,'assign',{fulfillmentPicId:'s2'});await drain();assert.equal(calls.length,before);
  r=await act(s2,r,'process');await drain();assert.equal((await stockRows(r.id)).filter(n=>n.eventType==='STOCK_REQUEST_ASSIGNED').length,1);
  r=await act(s2,r,'deliver',{quantity:5});await drain();
  let d=r.deliveries.find((d:any)=>!d.stockInRecordedAt);const receive={deliveryId:d.id,quantity:5,stockInConfirmed:true,stockInReference:'Manual demo'};
  const version=r.version;r=await act(s1,r,'receive',receive);await drain();await send(s1,'stock-requests/'+r.id+'/receive',{version,...receive}).expect(200);await drain();
  q=await stockRows(r.id);const partial=q.find(n=>n.eventType==='STOCK_REQUEST_RECEIVED')!;assert.equal(partial.recipientId,'s2');assert.match(partial.message,/Sisa kebutuhan: 7 pcs/);
  r=await act(s2,r,'deliver',{quantity:7});await drain();d=r.deliveries.find((d:any)=>!d.stockInRecordedAt);
  r=await act(s1,r,'receive',{deliveryId:d.id,quantity:7,stockInConfirmed:true});await drain();r=await act(s1,r,'close');await drain();
  q=await stockRows(r.id);assert.ok(q.every(n=>n.status==='SENT'));assert.equal(q.filter(n=>n.eventType==='STOCK_REQUEST_DELIVERED').length,2);assert.equal(q.filter(n=>n.eventType==='STOCK_REQUEST_RECEIVED').length,2);assert.equal(q.find(n=>n.eventType==='STOCK_REQUEST_CLOSED')!.recipientId,'s2');
 });
 await t.test('Process-with-PIC produces one assignment and falls back to Owner when outlet has no Leader',async()=>{
  let r=await createRequest();await drain();r=await act(leader,r,'process',{fulfillmentPicId:'s2'});await drain();const rows=await stockRows(r.id);assert.equal(rows.filter(n=>n.eventType==='STOCK_REQUEST_ASSIGNED').length,1);
  const other=(await send(users.get('s3')!,'stock-requests',{...requestBody,outletId:'b'}).expect(201)).body.data;await drain();assert.equal((await stockRows(other.id))[0].recipientId,'o');
 });
 await t.test('Stale request events, previous shipments, deleted requests, revoked recipients and category pause are skipped',async()=>{
  let r=await createRequest();r=await act(leader,r,'process',{fulfillmentPicId:'s2'});await drain();assert.equal((await stockRows(r.id)).find(n=>n.eventType==='STOCK_REQUEST_CREATED')!.status,'SKIPPED');
  r=await act(s2,r,'deliver',{quantity:3});const first=r.deliveries.find((d:any)=>!d.stockInRecordedAt);r=await act(s1,r,'receive',{deliveryId:first.id,quantity:3,stockInConfirmed:true});r=await act(s2,r,'deliver',{quantity:3});await drain();
  const delivered=(await stockRows(r.id)).filter(n=>n.eventType==='STOCK_REQUEST_DELIVERED');assert.equal(delivered.filter(n=>n.status==='SENT').length,1);assert.equal(delivered.filter(n=>n.status==='SKIPPED').length,1);
  const deleted=await createRequest();await db.stockRequest.update({where:{id:deleted.id},data:{deletedAt:new Date()}});await drain();assert.equal((await stockRows(deleted.id))[0].status,'SKIPPED');
  const a=await create();await drain();await send(o,'activities/'+a.id+'/comments',{body:'@s2 pause'}).expect(201);await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{mentionEnabled:false}});await drain();assert.equal((await rows(a.id)).find(n=>n.eventType==='MENTION')!.lastError,'NOTIFICATIONS_DISABLED');await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{mentionEnabled:true}});
 });
 await t.test('Rapid remove-and-reassign supersedes older unsent task and checklist assignments',async()=>{
  let a=await create();a=await edit(a,{picId:'s2'});a=await edit(a,{picId:'s1'});await drain();
  const sent=(await rows(a.id)).filter(n=>n.status==='SENT');assert.equal(sent.length,1);assert.equal(sent[0].recipientId,'s1');
  const b=await create({memberIds:['s2']});await drain();
  const step=await db.$transaction(async tx=>changeStep(tx,u,await getTask(tx,u,b.id),'create',{title:'Cek cepat',assigned_user_ids:['s2']}));
  for(const id of ['s1','s2'])await db.$transaction(async tx=>changeStep(tx,u,await getTask(tx,u,b.id),'edit',{checklist_id:step.checklist_id,assigned_user_ids:[id]}));
  await drain();const r=(await rows(b.id)).filter(n=>n.eventType==='CHECKLIST_ASSIGNED');assert.equal(r.filter(n=>n.status==='SENT').length,1);assert.equal(r.find(n=>n.status==='SENT')!.recipientId,'s2');
 });
 await t.test('Muted comments suppress mentions both when queued and before submission',async()=>{
  const a=await create();await drain();await db.notificationPreference.update({where:{userId:'s2'},data:{commentsEnabled:false}});
  await send(o,'activities/'+a.id+'/comments',{body:'@s2 muted'}).expect(201);assert.equal((await rows(a.id)).find(n=>n.eventType==='MENTION')!.lastError,'COMMENTS_MUTED');
  await db.notificationPreference.update({where:{userId:'s2'},data:{commentsEnabled:true}});await send(o,'activities/'+a.id+'/comments',{body:'@s2 queued'}).expect(201);
  await db.notificationPreference.update({where:{userId:'s2'},data:{commentsEnabled:false}});const before=calls.length;await drain();assert.equal(calls.length,before);assert.ok((await rows(a.id)).filter(n=>n.eventType==='MENTION').every(n=>n.status==='SKIPPED'));
  await db.notificationPreference.update({where:{userId:'s2'},data:{commentsEnabled:true}});
 });
 await t.test('Rollback has no events; downtime and ambiguous submission use existing retry safeguards for new events',async()=>{
  const count=await db.whatsAppNotification.count();await assert.rejects(db.$transaction(async tx=>{const a=await tx.activity.create({data:{workspace:'PILOT',type:'TASK',title:'Rollback',normalizedTitle:'rollback',createdById:'o',picId:'s1'}});await addNote(tx,u,await getTask(tx,u,a.id),'@s1 rollback');throw Error('rollback');}));assert.equal(await db.whatsAppNotification.count(),count);
  const a=await create();await drain();await send(o,'activities/'+a.id+'/comments',{body:'@s2 retry'}).expect(201);result={status:'RETRY',error:'PROVIDER_UNAVAILABLE',response:{}};await drain();const row=(await rows(a.id)).find(n=>n.eventType==='MENTION')!;assert.equal(row.status,'RETRY');assert.equal(row.attemptCount,1);
  await db.whatsAppNotification.update({where:{id:row.id},data:{nextRetryAt:new Date(0)}});result={status:'UNKNOWN',error:'SUBMISSION_UNCONFIRMED',response:{}};await drain();const before=calls.length;await drain();assert.equal(calls.length,before);assert.equal((await db.whatsAppNotification.findUniqueOrThrow({where:{id:row.id}})).status,'UNKNOWN');
  result={status:'SENT',messageId:'mock-actions',response:{}};
  const history=(await o.get('/team/api/whatsapp/history?eventType=MENTION').expect(200)).body;assert.ok(history.data.length&&history.data.every((r:any)=>r.eventType==='MENTION'));
  await s1.get('/team/api/whatsapp/history?eventType=MENTION').expect(403);
 });
}
