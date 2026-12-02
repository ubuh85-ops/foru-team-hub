import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient,WhatsAppSetting} from '@prisma/client';
import request from 'supertest';
import {createApp} from '../src/app.js';
import type {Config} from '../src/config.js';
import type {PosClient} from '../src/types.js';
import {loadWhatsAppConfig} from '../src/whatsapp/config.js';
import {dailyWindow,readDailySummary,enqueueDailyGroupSummary,dailySummaryMessage,summaryDue} from '../src/whatsapp/daily-summary.js';
import {createWhatsAppWorker} from '../src/whatsapp/worker.js';
import type {WhatsAppProvider,Submission} from '../src/whatsapp/provider.js';

export async function dailyWhatsAppTests(t:TestContext,db:PrismaClient,cfg:Config,pos:PosClient,origin:string){
 const settings=loadWhatsAppConfig(cfg.publicUrl,{WHATSAPP_NOTIFICATION_ENABLED:'true',WHATSAPP_DAILY_GROUP_ID:'120363000000000000@g.us',WHATSAPP_DAILY_GROUP_NAME:'DEMO FORU Group'});
 const calls:{to:string;message:string;key:string}[]=[];
 let result:Submission={status:'SENT',messageId:'mock-daily-id',response:{providerAccepted:true}};
 const provider:WhatsAppProvider={send:async input=>{calls.push(input);return result;},health:async()=>({reachable:true,channelReady:true})};
 const {app,whatsapp}=createApp(db,{...cfg,whatsapp:settings},{pos,jobsEnabled:false,whatsappProvider:provider});
 const login=async(name:string)=>{const a=request.agent(app);await a.post('/team/api/auth/login').set('Origin',origin).send({username:name,password:'test-only'}).expect(200);return a;};
 const owner=await login('o'),staff=await login('s1');
 const {date,start}=dailyWindow(new Date()),now=new Date(date+'T09:05:00+07:00');
 const oldOutlets=await db.outlet.findMany({where:{workspace:'PILOT'},select:{id:true,active:true}});
 await db.outlet.updateMany({where:{workspace:'PILOT'},data:{active:false}});
 await db.outlet.create({data:{id:'daily-test-outlet',workspace:'PILOT',name:'DEMO Daily Huis',code:'daily-test'}});
 t.after(async()=>{await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{dailySummaryEnabled:false}});for(const o of oldOutlets)await db.outlet.update({where:{id:o.id},data:{active:o.active}});await db.outlet.update({where:{id:'daily-test-outlet'},data:{active:false}});});
 const row=(extra:object={})=>({workspace:'PILOT' as const,type:'TASK' as const,outletId:'daily-test-outlet',createdById:'o',title:'DEMO normal',normalizedTitle:'demo normal',...extra});
 await db.activity.createMany({data:[row({title:'DEMO overdue',dueAt:new Date(start.getTime()-3600000)}),row({dueAt:new Date(start.getTime()+12*3600000)}),row({status:'DONE',completedAt:new Date(start.getTime()+3600000),archivedAt:new Date()}),row({title:'PRIVATE MUST NEVER SHARE',outletId:null}),row({title:'DELETED MUST NEVER SHARE',deletedAt:new Date()}),row({title:'ARCHIVED MUST NEVER SHARE',archivedAt:new Date()}),row({title:'DEMO WORKSPACE MUST NEVER SHARE',workspace:'DEMO'})]});
 for(const status of ['OPEN','PROCESSING','DELIVERED','RECEIVED','CLOSED'] as const)await db.stockRequest.create({data:{workspace:'PILOT',outletId:'daily-test-outlet',requesterId:'o',itemName:'DEMO '+status,requestedQuantity:12,unit:'pcs',status,priority:status==='OPEN'?'URGENT':'NORMAL',closedAt:status==='CLOSED'?new Date(start.getTime()+3600000):null}});
 await db.stockRequest.create({data:{workspace:'PILOT',outletId:'daily-test-outlet',requesterId:'o',itemName:'DELETED REQUEST',requestedQuantity:1,unit:'pcs',deletedAt:new Date()}});
 let setting:WhatsAppSetting;
 await t.test('Actual summary counts current tasks, completion by WIB date and all request stages; private/demo/deleted data excluded',async()=>{
  const snapshot=await db.$transaction(tx=>readDailySummary(tx,now));
  assert.deepEqual([snapshot.tasks,snapshot.today,snapshot.overdue,snapshot.done,snapshot.open,snapshot.processing,snapshot.delivered,snapshot.received,snapshot.closed],[2,1,1,1,1,1,1,1,1]);
  assert.equal(snapshot.highlights.length,3);assert.match(snapshot.highlights[0],/OPEN/);assert.match(snapshot.highlights[1],/overdue/);assert.match(snapshot.highlights[2],/DELIVERED/);
  const text=dailySummaryMessage(snapshot,settings.baseUrl);assert.ok(!/PRIVATE|DELETED|ARCHIVED|WORKSPACE/.test(text));assert.match(text,/data aktual/);assert.match(text,/menunggu penutupan/);assert.ok(text.includes('/team/my-todo'));
 });
 await t.test('Owner controls group schedule, staff cannot access preview; no target and invalid hours are rejected',async()=>{
  await staff.get('/team/api/whatsapp/daily-preview').expect(403);
  const before=calls.length;const preview=(await owner.get('/team/api/whatsapp/daily-preview').expect(200)).body.data;assert.equal(preview.group,'DEMO FORU Group');assert.equal(calls.length,before);
  let current=(await owner.get('/team/api/whatsapp/settings')).body.data;
  const body={enabled:true,newTaskEnabled:true,dailySummaryEnabled:true,dailySummaryHour:9,dailySummaryMinute:0,version:current.version};
  await staff.put('/team/api/whatsapp/settings').set('Origin',origin).send(body).expect(403);
  await owner.put('/team/api/whatsapp/settings').set('Origin',origin).send({...body,dailySummaryHour:24}).expect(400);
  await owner.put('/team/api/whatsapp/settings').set('Origin',origin).send(body).expect(200);
  current=(await owner.get('/team/api/whatsapp/settings')).body.data;assert.equal(current.dailySummaryEnabled,true);assert.equal(current.dailySummaryGroup,'DEMO FORU Group');
  await owner.put('/team/api/whatsapp/settings').set('Origin',origin).send({enabled:true,newTaskEnabled:true,version:current.version}).expect(200);
  setting=await db.whatsAppSetting.findUniqueOrThrow({where:{workspace:'PILOT'}});assert.equal(setting.dailySummaryEnabled,true);assert.ok(setting.dailySummarySince);
  const noTarget=createApp(db,{...cfg,whatsapp:loadWhatsAppConfig(cfg.publicUrl,{WHATSAPP_NOTIFICATION_ENABLED:'true'})},{pos,jobsEnabled:false,whatsappProvider:provider});
  const a=request.agent(noTarget.app);await a.post('/team/api/auth/login').set('Origin',origin).send({username:'o',password:'test-only'}).expect(200);await a.put('/team/api/whatsapp/settings').set('Origin',origin).send({...body,version:setting.version}).expect(409);
 });
 await t.test('Activation after scheduled slot waits until next day, before-slot activation is eligible at 09:00 WIB',async()=>{
  assert.equal(summaryDue({...setting,dailySummarySince:new Date(date+'T09:01:00+07:00')},now),false);
  assert.equal(summaryDue({...setting,dailySummarySince:new Date(date+'T08:00:00+07:00')},new Date(date+'T08:59:59+07:00')),false);
  assert.equal(summaryDue({...setting,dailySummarySince:new Date(date+'T08:00:00+07:00')},new Date(date+'T09:00:00+07:00')),true);
 });
 await t.test('Concurrent scheduler ticks create exactly one persistent group summary per WIB date',async()=>{
  await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{dailySummarySince:new Date(date+'T08:00:00+07:00')}});
  await Promise.all([enqueueDailyGroupSummary(db,settings,now),enqueueDailyGroupSummary(db,settings,now),enqueueDailyGroupSummary(db,settings,now)]);
  const rows=await db.whatsAppNotification.findMany({where:{eventType:'DAILY_GROUP_SUMMARY',summaryDate:date}});assert.equal(rows.length,1);assert.equal(rows[0].recipientId,null);assert.equal(rows[0].groupId,settings.dailyGroup!.id);
  for(let i=0;i<4;i++)await whatsapp.dispatch();
  const sent=await db.whatsAppNotification.findUniqueOrThrow({where:{id:rows[0].id}});assert.equal(sent.status,'SENT');assert.equal(sent.providerMessageId,'mock-daily-id');assert.equal(calls.filter(c=>c.key===rows[0].idempotencyKey).length,1);assert.equal(calls.find(c=>c.key===rows[0].idempotencyKey)!.to,settings.dailyGroup!.id);
  await enqueueDailyGroupSummary(db,{...settings,dailyGroup:{id:'120363000000000001@g.us',name:'Other demo group'}},now);assert.equal(await db.whatsAppNotification.count({where:{eventType:'DAILY_GROUP_SUMMARY',summaryDate:date}}),1);
 });
 const synthetic=(key:string,dateValue=date)=>({workspace:'PILOT' as const,eventType:'DAILY_GROUP_SUMMARY' as const,groupId:settings.dailyGroup!.id,summaryDate:dateValue,recipientId:null,message:'Synthetic daily test only',taskSnapshot:{title:'DEMO'},idempotencyKey:'DAILY_GROUP_SUMMARY:TEST:'+key});
 await t.test('Expired, disabled and changed-target summaries are never submitted',async()=>{
  const before=calls.length;
  const old=await db.whatsAppNotification.create({data:synthetic('old','2000-01-01')});await whatsapp.dispatch();assert.equal((await db.whatsAppNotification.findUniqueOrThrow({where:{id:old.id}})).lastError,'SUMMARY_EXPIRED');
  const changed=await db.whatsAppNotification.create({data:synthetic('changed')});await createWhatsAppWorker(db,{...settings,dailyGroup:{id:'120363000000000001@g.us',name:'Other demo'}},provider).dispatch();assert.equal((await db.whatsAppNotification.findUniqueOrThrow({where:{id:changed.id}})).lastError,'GROUP_TARGET_CHANGED');
  const off=await db.whatsAppNotification.create({data:synthetic('off')});await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{dailySummaryEnabled:false}});await whatsapp.dispatch();assert.equal((await db.whatsAppNotification.findUniqueOrThrow({where:{id:off.id}})).lastError,'NOTIFICATIONS_DISABLED');assert.equal(calls.length,before);
  await db.whatsAppSetting.update({where:{workspace:'PILOT'},data:{dailySummaryEnabled:true}});
 });
 await t.test('Group timeouts stay UNKNOWN with no repeat; group history is Owner-only',async()=>{
  const record=await db.whatsAppNotification.create({data:synthetic('unknown')});result={status:'UNKNOWN',error:'SUBMISSION_UNCONFIRMED',response:{}};await whatsapp.dispatch();const before=calls.length;await whatsapp.dispatch();assert.equal(calls.length,before);const saved=await db.whatsAppNotification.findUniqueOrThrow({where:{id:record.id}});assert.equal(saved.status,'UNKNOWN');
  await owner.post('/team/api/whatsapp/history/'+record.id+'/retry').set('Origin',origin).send({confirm:true,version:saved.version}).expect(409);
  const history=(await owner.get('/team/api/whatsapp/history?eventType=DAILY_GROUP_SUMMARY').expect(200)).body;assert.ok(history.data.every((r:any)=>r.eventType==='DAILY_GROUP_SUMMARY'));await staff.get('/team/api/whatsapp/history').expect(403);
 });
}
