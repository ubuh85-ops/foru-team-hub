import {readFile} from 'node:fs/promises';
import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
import {createApp} from '../src/app.js';
import type {Config} from '../src/config.js';
import type {PosClient} from '../src/types.js';
import {loadWhatsAppConfig} from '../src/whatsapp/config.js';
import type {Submission,WhatsAppProvider} from '../src/whatsapp/provider.js';
import {recordTaskAssignment} from '../src/whatsapp/outbox.js';
import {createWhatsAppWorker} from '../src/whatsapp/worker.js';
import {createTask,updateTask,getTask} from '../src/mcp-task-service.js';

export async function whatsappTests(t:TestContext,db:PrismaClient,cfg:Config,pos:PosClient,origin:string){
 const settings=loadWhatsAppConfig(cfg.publicUrl,{WHATSAPP_NOTIFICATION_ENABLED:'true'});
 let result:Submission={status:'SENT',messageId:'mock-submission-id',response:{providerAccepted:true}};
 const calls:{to:string;key:string}[]=[];
 const provider:WhatsAppProvider={send:async input=>{calls.push(input);return result;},health:async()=>({reachable:true,channelReady:true})};
 const {app,whatsapp}=createApp(db,{...cfg,whatsapp:settings},{pos,jobsEnabled:false,whatsappProvider:provider});
 const login=async(name:string)=>{const a=request.agent(app);await a.post('/team/api/auth/login').set('Origin',origin).send({username:name,password:'test-only'}).expect(200);return a;};
 const o=await login('o'),staff=await login('s1'),leader=await login('lead');
 const base={type:'TASK',title:'WHATSAPP TEST',outletId:'h',picId:'s1',memberIds:[],description:'Synthetic task',dueAt:null};
 const create=async(input:object={})=>(await o.post('/team/api/activities').set('Origin',origin).send({...base,...input}).expect(201)).body.data;
 const rows=(taskId:string)=>db.whatsAppNotification.findMany({where:{taskId,eventType:{in:['TASK_CREATED_WITH_PIC','TASK_INITIAL_PIC_ASSIGNED']}},orderBy:{recipientId:'asc'}});
 await t.test('WhatsApp admin settings and phone management are Owner-only and hide credentials',async()=>{
  await request(app).get('/team/api/whatsapp/settings').expect(401);
  for(const a of [staff,leader])for(const path of ['settings','recipients','connection','history'])await a.get('/team/api/whatsapp/'+path).expect(403);
  await o.get('/team/api/whatsapp/settings').set('x-foru-mode','demo').expect(403);
  const setting=(await o.get('/team/api/whatsapp/settings').expect(200)).body.data;assert.ok(!JSON.stringify(setting).includes('gatewayToken'));
  await o.put('/team/api/whatsapp/settings').set('Origin',origin).send({enabled:true,newTaskEnabled:true,version:setting.version}).expect(200);
  await o.put('/team/api/whatsapp/settings').set('Origin',origin).send({enabled:true,newTaskEnabled:true,version:setting.version}).expect(409);
  for(const [id,phone] of [['s1','0812 3456 7890'],['s2','+62 813 3456 7890']]){
   const user=await db.user.findUniqueOrThrow({where:{id}});
   await o.put('/team/api/whatsapp/recipients/'+id).set('Origin',origin).send({whatsappNumber:phone,version:user.version}).expect(200);
  }
  assert.equal((await db.user.findUniqueOrThrow({where:{id:'s1'}})).whatsappNumber,'+6281234567890');
  const user=await db.user.findUniqueOrThrow({where:{id:'s1'}});
  await o.put('/team/api/whatsapp/recipients/s1').set('Origin',origin).send({whatsappNumber:'invalid',version:user.version}).expect(400);
  await staff.put('/team/api/whatsapp/recipients/s1').set('Origin',origin).send({whatsappNumber:'081234567890',version:user.version}).expect(403);
  const bootstrap=(await staff.get('/team/api/bootstrap')).body;assert.ok(!JSON.stringify(bootstrap).includes('whatsappNumber'));
  const before=calls.length;await o.get('/team/api/whatsapp/connection').expect(200);assert.equal(calls.length,before);
 });
 await t.test('Committed task with multiple assigned PICs queues individual messages exactly once',async()=>{
  const before=calls.length,task=await create({memberIds:['s2']});
  assert.equal(calls.length,before);assert.equal((await rows(task.id)).length,2);
  await db.$transaction(tx=>recordTaskAssignment(tx,task.id,'TASK_CREATED_WITH_PIC'));
  assert.equal((await rows(task.id)).length,2);
  await Promise.all([whatsapp.dispatch(),createWhatsAppWorker(db,settings,provider).dispatch()]);
  const sent=await rows(task.id);assert.ok(sent.every(n=>n.status==='SENT'&&n.providerMessageId==='mock-submission-id'&&n.sentAt));
  assert.equal(calls.length-before,2);assert.equal(new Set(calls.slice(before).map(c=>c.key)).size,2);
  assert.ok(sent[0].message.includes('WIB')===false);assert.ok(sent[0].message.includes('task='+task.id));
 });
 await t.test('Unassigned task sends nothing; first assignment sends once; edits and reassignment do not resend',async()=>{
  let task=await create({picId:null});assert.equal((await rows(task.id)).length,0);
  task=(await o.patch('/team/api/activities/'+task.id).set('Origin',origin).send({...base,picId:'s1',memberIds:['s2'],version:task.version}).expect(200)).body.data;
  assert.ok((await rows(task.id)).every(n=>n.eventType==='TASK_INITIAL_PIC_ASSIGNED'));
  task=(await o.patch('/team/api/activities/'+task.id).set('Origin',origin).send({...base,picId:'s1',memberIds:['s2'],title:'Unrelated edit',version:task.version}).expect(200)).body.data;
  task=(await o.patch('/team/api/activities/'+task.id).set('Origin',origin).send({...base,picId:null,version:task.version}).expect(200)).body.data;
  await o.patch('/team/api/activities/'+task.id).set('Origin',origin).send({...base,picId:'s1',version:task.version}).expect(200);
  assert.equal((await rows(task.id)).length,2);await whatsapp.dispatch();
 });
 await t.test('MCP task service uses the same outbox for create and initial assignment with idempotent retries',async()=>{
  const {asActor}=await import('../src/permissions.js'),u=(await asActor(db,'o'))!;
  const input={title:'MCP WhatsApp test',assigned_user_ids:['s1','s2']};
  const first=await createTask(db,u,'wa-create',input),second=await createTask(db,u,'wa-create',input);
  assert.equal(first.task_id,second.task_id);assert.equal((await rows(first.task_id)).length,2);
  const unassigned=await createTask(db,u,'wa-assign',{title:'MCP first assignment'});
  await db.$transaction(async tx=>{const task=await getTask(tx,u,unassigned.task_id);await updateTask(tx,u,task,{task_id:task.id,assigned_user_ids:['s1']},'assign');});
  assert.equal((await rows(unassigned.task_id))[0].eventType,'TASK_INITIAL_PIC_ASSIGNED');
  await whatsapp.dispatch();
 });
 await t.test('Invalid or missing phones are skipped without sending; disabled and demo tasks do not send',async()=>{
  await db.user.update({where:{id:'s1'},data:{whatsappNumber:'invalid legacy value'}});
  const invalid=await create();assert.equal((await rows(invalid.id))[0].status,'SKIPPED');assert.equal((await rows(invalid.id))[0].lastError,'INVALID_WHATSAPP_NUMBER');
  await db.user.update({where:{id:'s1'},data:{whatsappNumber:null}});
  const missing=await create();assert.equal((await rows(missing.id))[0].lastError,'MISSING_WHATSAPP_NUMBER');
  await db.user.update({where:{id:'s1'},data:{whatsappNumber:'+6281234567890'}});
  await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{enabled:false}});
  const disabled=await create();assert.equal((await rows(disabled.id))[0].status,'SKIPPED');
  await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{enabled:true}});
  const demoUser=await db.user.findFirstOrThrow({where:{workspace:'DEMO',state:'ACTIVE'}});
  const demoTask=await db.activity.create({data:{workspace:'DEMO',type:'TASK',title:'DEMO WhatsApp',normalizedTitle:'demo whatsapp',createdById:demoUser.id,picId:demoUser.id}});
  await db.$transaction(tx=>recordTaskAssignment(tx,demoTask.id,'TASK_CREATED_WITH_PIC'));
  assert.equal((await rows(demoTask.id))[0].status,'SKIPPED');
  const before=calls.length;await whatsapp.dispatch();assert.equal(calls.length,before);
 });
 await t.test('Task transaction rollback leaves no WhatsApp event or partial guard',async()=>{
  const count=await db.whatsAppNotification.count();
  await assert.rejects(db.$transaction(async tx=>{
   const task=await tx.activity.create({data:{workspace:'PILOT',type:'TASK',title:'Rollback WA',normalizedTitle:'rollback',createdById:'o',picId:'s1',outletId:'h'}});
   await recordTaskAssignment(tx,task.id,'TASK_CREATED_WITH_PIC');throw Error('rollback');
  }));
  assert.equal(await db.whatsAppNotification.count(),count);
 });
 await t.test('OpenClaw downtime keeps task creation successful and follows 1, 5, 15 minute retries',async()=>{
  const task=await create();result={status:'RETRY',error:'PROVIDER_UNAVAILABLE',response:{transportFailed:true}};
  for(const [i,minutes] of [1,5,15].entries()){
   await whatsapp.dispatch();const row=(await rows(task.id))[0];assert.equal(row.status,'RETRY');assert.equal(row.attemptCount,i+1);
   assert.ok(Math.abs(row.nextRetryAt!.getTime()-Date.now()-minutes*60000)<5000);
   await db.whatsAppNotification.update({where:{id:row.id},data:{nextRetryAt:new Date(0)}});
  }
  await whatsapp.dispatch();const failed=(await rows(task.id))[0];assert.equal(failed.status,'FAILED');assert.equal(failed.attemptCount,4);
  await staff.post('/team/api/whatsapp/history/'+failed.id+'/retry').set('Origin',origin).send({version:failed.version,confirm:true}).expect(403);
  await o.post('/team/api/whatsapp/history/'+failed.id+'/retry').set('Origin',origin).send({version:failed.version,confirm:true}).expect(202);
  result={status:'SENT',messageId:'mock-recovered',response:{messageId:'mock-recovered'}};await whatsapp.dispatch();assert.equal((await rows(task.id))[0].status,'SENT');
 });
 await t.test('Timeouts and interrupted leases are UNKNOWN and cannot be retried automatically or manually',async()=>{
  const task=await create();result={status:'UNKNOWN',error:'PROVIDER_OUTCOME_UNKNOWN',response:{}};
  await whatsapp.dispatch();const unknown=(await rows(task.id))[0];assert.equal(unknown.status,'UNKNOWN');
  const before=calls.length;await whatsapp.dispatch();assert.equal(calls.length,before);
  await o.post('/team/api/whatsapp/history/'+unknown.id+'/retry').set('Origin',origin).send({version:unknown.version,confirm:true}).expect(409);
  const abandoned=await create();await db.whatsAppNotification.updateMany({where:{taskId:abandoned.id},data:{status:'PROCESSING',leaseUntil:new Date(0),leaseToken:'expired'}});
  await whatsapp.dispatch();assert.equal((await rows(abandoned.id))[0].status,'UNKNOWN');assert.equal(calls.length,before);
  result={status:'SENT',messageId:'mock-later',response:{messageId:'mock-later'}};
 });
 await t.test('Revoked assignments and deleted tasks are skipped before submission',async()=>{
  const task=await create();await db.activity.update({where:{id:task.id},data:{picId:'s2'}});
  const deleted=await create();await db.activity.update({where:{id:deleted.id},data:{deletedAt:new Date()}});
  const before=calls.length;await whatsapp.dispatch();assert.equal(calls.length,before);
  assert.equal((await rows(task.id))[0].lastError,'RECIPIENT_UNASSIGNED');assert.equal((await rows(deleted.id))[0].lastError,'TASK_UNAVAILABLE');
 });
 await t.test('Environment kill switch, paused settings and changed numbers prevent pending submission',async()=>{
  const masterOff=await create();const before=calls.length;
  await createWhatsAppWorker(db,{...settings,enabled:false},provider).dispatch();assert.equal((await rows(masterOff.id))[0].status,'SKIPPED');
  const paused=await create();await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{enabled:false}});
  await whatsapp.dispatch();assert.equal((await rows(paused.id))[0].status,'SKIPPED');await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{enabled:true}});
  const changed=await create();await db.user.update({where:{id:'s1'},data:{whatsappNumber:'+6281434567890'}});
  await whatsapp.dispatch();assert.equal((await rows(changed.id))[0].lastError,'RECIPIENT_NUMBER_CHANGED');assert.equal(calls.length,before);
  await db.user.update({where:{id:'s1'},data:{whatsappNumber:'+6281234567890'}});
 });
 await t.test('Test messages require explicit confirmation and are durably idempotent; history is admin-only',async()=>{
  const key=crypto.randomUUID(),body={recipientId:'s1',idempotencyKey:key};
  await o.post('/team/api/whatsapp/test').set('Origin',origin).send(body).expect(400);
  const first=(await o.post('/team/api/whatsapp/test').set('Origin',origin).send({...body,confirm:true}).expect(202)).body.data;
  const retry=(await o.post('/team/api/whatsapp/test').set('Origin',origin).send({...body,confirm:true}).expect(202)).body.data;assert.equal(first.id,retry.id);
  const before=calls.length;await whatsapp.dispatch();assert.equal(calls.length,before+1);
  const history=(await o.get('/team/api/whatsapp/history?status=SENT').expect(200)).body;assert.ok(history.data.every((r:any)=>r.status==='SENT'));assert.ok(!JSON.stringify(history).includes('leaseToken'));
 });
 await t.test('Migration backfills historic assignment and preserves first assignment for legacy unassigned tasks',async()=>{
  const old=await db.activity.create({data:{workspace:'PILOT',type:'TASK',title:'Legacy removed members',normalizedTitle:'legacy',createdById:'o'}});
  await db.activityLog.create({data:{activityId:old.id,actorId:'o',action:'UPDATED',message:'Fixture previous assignment',previousValue:{memberIds:['s1']},newValue:{memberIds:[]}}});
  const unassigned=await db.activity.create({data:{workspace:'PILOT',type:'TASK',title:'Legacy never assigned',normalizedTitle:'legacy new',createdById:'o'}});
  const sql=await readFile(new URL('../prisma/migrations/20261127_whatsapp_task_outbox/migration.sql',import.meta.url),'utf8');
  await db.$executeRawUnsafe(sql.slice(sql.indexOf('-- Existing assigned tasks')));
  assert.ok((await db.activity.findUniqueOrThrow({where:{id:old.id}})).whatsappInitialAssignmentAt);
  assert.equal((await db.activity.findUniqueOrThrow({where:{id:unassigned.id}})).whatsappInitialAssignmentAt,null);
  for(const task of [old,unassigned])await db.$transaction(async tx=>{
   await tx.activity.update({where:{id:task.id},data:{picId:'s1'}});
   await recordTaskAssignment(tx,task.id,'TASK_INITIAL_PIC_ASSIGNED');
  });
  assert.equal((await rows(old.id)).length,0);assert.equal((await rows(unassigned.id)).length,1);
 });
}
