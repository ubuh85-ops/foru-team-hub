import {dailyWhatsAppTests} from './whatsapp-daily.cases.js';
import {whatsappActionTests} from './whatsapp-actions.cases.js';
import {whatsappTests} from './whatsapp.cases.js';
import {myTodoTests} from './my-todo.cases.js';
import {mcpTests} from './mcp.cases.js';
import {taskArchiveTests} from "./task-archive.cases.js";
import {taskTeamTests} from './task-team.cases.js';
import {trashTests} from './trash.cases.js';
import {stockRequestTests} from './stock-requests.cases.js';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createDb} from '../src/db.js';
import {createApp} from '../src/app.js';
import {ApiError} from '../src/errors.js';
import {createJobs,quietUntil} from '../src/push.js';
import {seedDemo} from '../src/seed.js';
import {periodRange,wibDate} from '../src/dates.js';
import {hash,seal,posClient} from '../src/auth.js';
import {encode64,encryptPush,encryptionKeys,decode64,vapidHeader,validateEndpoint} from '../src/lib/webpush.mjs';
import type {Config} from '../src/config.js';
import type {PosClient} from '../src/types.js';

const url=process.env.DATABASE_URL;
if(!url||new URL(url).pathname!=='/foru_hub_test'||!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('Tests require isolated localhost database named foru_hub_test.');
const db=createDb(url),dir=await mkdtemp(join(tmpdir(),'foru-v2-test-'));await mkdir(join(dir,'attachments'));
const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),j=await crypto.subtle.exportKey('jwk',pair.privateKey);
const cfg:Config={environment:'test',port:4091,basePath:'/team',publicUrl:'http://foru.test/team/',posApiUrl:'https://pos.test/api',businessId:'business_foru',dataDir:dir,key:randomBytes(32),vapidPublic:encode64(await crypto.subtle.exportKey('raw',pair.publicKey)),vapidPrivate:j.d!,localDemo:false,readOnly:false};
let outage=false;const revoked=new Set<string>();
const pos:PosClient={async login(username,password){if(password!=='test-only')throw new ApiError(401,'Salah');return {token:'test-token:'+username,user:{id:username}};},async verify(token,id){if(outage)throw new ApiError(503,'POS unavailable');if(revoked.has(id)||token!=='test-token:'+id)throw new ApiError(401,'Revoked');return {id,status:'ACTIVE',name:id,membership:{businessId:'business_foru',status:'ACTIVE'}};}};
const {app}=createApp(db,cfg,{pos,jobsEnabled:false}),origin='http://foru.test',agents=new Map<string,ReturnType<typeof request.agent>>();
const agent=(name:string)=>agents.get(name)!;
async function login(name:string){const a=request.agent(app);await a.post('/team/api/auth/login').set('Origin',origin).send({username:name,password:'test-only'}).expect(200);agents.set(name,a);return a;}
function payload(overrides:Record<string,unknown>={}){return {type:'TASK',title:'Persiapan operasional',description:'Uji tersimpan',category:'Operasional',outletId:'h',picId:'s1',priority:'NORMAL',dueAt:new Date(Date.now()+3600000).toISOString(),...overrides};}
async function create(name:string,overrides:Record<string,unknown>={}){return (await agent(name).post('/team/api/activities').set('Origin',origin).send(payload(overrides)).expect(201)).body.data;}
after(async()=>{await db.$disconnect();await rm(dir,{recursive:true,force:true});});

test('Full operations and authorization against PostgreSQL',async t=>{
 const tables=await db.$queryRaw<{tablename:string}[]>`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations'`;
 for(const {tablename}of tables)assert.match(tablename,/^[A-Za-z]+$/);
 await db.$executeRawUnsafe('TRUNCATE '+tables.map(t=>'"'+t.tablename+'"').join(',')+' CASCADE');
 await db.outlet.createMany({data:[{id:'h',name:'Huis',code:'huis'},{id:'l',name:'LRT',code:'lrt'},{id:'b',name:'Basecamp',code:'basecamp'}]});
 for(const [id,role,outlets]of [['o','OWNER',['h','l','b']],['lead','LEADER',['h','l']],['s1','STAFF',['h']],['s2','STAFF',['h']],['s3','STAFF',['b']]]as const)await db.user.create({data:{id,username:id,name:id,role,state:'ACTIVE',posUserId:id,outlets:{create:outlets.map(outletId=>({outletId}))}}});
 for(const name of ['o','lead','s1','s2','s3'])await login(name);
 await t.test('POS auth rejects forged identity, wrong tenant, revocation and cross-origin',async()=>{
  await request(app).get('/team/api/bootstrap').set('x-oai-user-id','o').set('x-user-role','OWNER').expect(401);
  await agent('o').post('/team/api/activities').set('Origin','https://other.test').send(payload()).expect(403);
  await request(app).post('/team/auth/demo-local').set('Origin',origin).send({}).expect(404);
  revoked.add('s3');await agent('s3').get('/team/api/bootstrap').expect(401);revoked.clear();
  const bad=posClient(cfg,async()=>new Response(JSON.stringify({id:'x',status:'ACTIVE',membership:{businessId:'other',status:'ACTIVE'}}),{status:200}));await assert.rejects(()=>bad.verify('t','x'),(e:unknown)=>e instanceof ApiError&&e.status===403);
 });
 let task:any,stock:any,purchase:any;
 await t.test('Staff assigns eligible PIC; backend enforces member and outlet scopes',async()=>{
  task=await create('s1',{picId:'s2'});assert.equal(task.picId,'s2');
  await agent('s1').post('/team/api/activities').set('Origin',origin).send(payload({picId:'s3'})).expect(400);
  await agent('s1').post('/team/api/activities').set('Origin',origin).send(payload({outletId:'b',picId:'s3'})).expect(403);
  await agent('s3').get('/team/api/activities/'+task.id).expect(404);
  await agent('s1').patch('/team/api/activities/'+task.id+'/status').set('Origin',origin).send({version:1,status:'DONE'}).expect(403);
  await agent('s3').get('/team/api/activities?outletId=h').expect(403);
  await agent('lead').get('/team/api/activities/'+task.id).expect(200);
  await agent('s1').get('/team/api/reports').expect(403);
 });
 await t.test('CAS reassign/priority/deadline persists and records before/after with notifications',async()=>{
  const b=payload({version:1,picId:'s1',priority:'URGENT',dueAt:new Date(Date.now()+7200000).toISOString()});
  const [r1,r2]=await Promise.all([agent('lead').patch('/team/api/activities/'+task.id).set('Origin',origin).send(b),agent('lead').patch('/team/api/activities/'+task.id).set('Origin',origin).send(b)]);assert.deepEqual([r1.status,r2.status].sort(),[200,409]);
  task=(await agent('s1').get('/team/api/activities/'+task.id).expect(200)).body.data;
  assert.equal(task.picId,'s1');assert.equal(task.version,2);assert.equal(task.priority,'URGENT');
  for(const action of ['CREATED','UPDATED','PIC_REASSIGNED','PRIORITY_CHANGED','DEADLINE_CHANGED'])assert.ok(task.history.some((l:any)=>l.action===action));
  const n=await db.notification.findFirst({where:{activityId:task.id,recipientId:'s1',type:'REASSIGNMENT'}});assert.ok(n);
 });
 await t.test('Stock numeric validation; purchase duplicate and linked-source guard; direct completion',async()=>{
  await agent('s1').post('/team/api/activities').set('Origin',origin).send(payload({type:'STOCK_ALERT',stock:{currentStock:2,unit:'pcs',condition:'OUT'}})).expect(400);
  await agent('s1').post('/team/api/activities').set('Origin',origin).send(payload({type:'STOCK_ALERT',stock:{currentStock:0.0001,unit:'pcs',condition:'LOW'}})).expect(400);
  stock=await create('s1',{type:'STOCK_ALERT',title:'Susu segar',stock:{currentStock:2,minimumStock:5,unit:'liter',condition:'LOW'}});
  purchase=await create('s1',{type:'PURCHASE_REQUEST',title:'Beli susu',purchase:{quantity:6,unit:'liter',purpose:'Stok besok',sourceStockAlertId:stock.id}});
  await agent('s1').post('/team/api/activities').set('Origin',origin).send(payload({type:'PURCHASE_REQUEST',title:'Beli susu',purchase:{quantity:1,unit:'liter'}})).expect(409);
  await agent('s1').post('/team/api/activities').set('Origin',origin).send(payload({type:'PURCHASE_REQUEST',title:'Nama lain',purchase:{quantity:1,unit:'liter',sourceStockAlertId:stock.id}})).expect(409);
  await agent('s1').patch('/team/api/activities/'+purchase.id+'/status').set('Origin',origin).send({version:1,status:'APPROVED'}).expect(400);
  let r=await agent('s1').patch('/team/api/activities/'+purchase.id+'/status').set('Origin',origin).send({version:1,status:'IN_PROGRESS'}).expect(200);
  r=await agent('s1').patch('/team/api/activities/'+purchase.id+'/status').set('Origin',origin).send({version:r.body.data.version,status:'DONE',actualAmount:156000,purchasedQuantity:6,purchaseDate:'2026-11-18T00:00:00+07:00',completionNotes:'Sudah dibeli'}).expect(200);
  assert.equal(r.body.data.purchase.actualAmount,'156000');assert.equal(r.body.data.status,'DONE');
  r=await agent('s1').patch('/team/api/activities/'+stock.id+'/status').set('Origin',origin).send({version:1,status:'DONE',replenishedQuantity:6}).expect(200);assert.equal(r.body.data.stock.replenishedQuantity,'6');
 });
 await t.test('Reusable checklist snapshots reset independently; immutable labels; CAS; finish/reopen',async()=>{
  const template=(await agent('s1').post('/team/api/templates').set('Origin',origin).send({title:'Persiapan bazar',category:'event',outletIds:['h'],steps:[{label:'Bahan baku'},{label:'Alat masak'}]}).expect(201)).body.data;
  const one=await create('s1',{templateId:template.id,templateVersion:1}),two=await create('s1',{templateId:template.id,templateVersion:1});assert.notEqual(one.steps[0].id,two.steps[0].id);
  await agent('s1').patch('/team/api/templates/'+template.id).set('Origin',origin).send({version:1,title:'Bazar baru',category:'event',outletIds:['h'],steps:[{label:'Label baru'}]}).expect(200);
  assert.equal((await agent('s1').get('/team/api/activities/'+one.id)).body.data.steps[0].label,'Bahan baku');
  await agent('s1').patch('/team/api/activities/'+one.id+'/status').set('Origin',origin).send({version:1,status:'DONE'}).expect(400);
  await agent('s1').put('/team/api/activities/'+one.id+'/checklist').set('Origin',origin).send({version:1,steps:one.steps.map((s:any)=>({...s,label:'Changed',done:true}))}).expect(400);
  let r=await agent('s1').put('/team/api/activities/'+one.id+'/checklist').set('Origin',origin).send({version:1,steps:one.steps.map((s:any)=>({...s,done:true,note:'Siap'}))}).expect(200);assert.equal(r.body.data.status,'IN_PROGRESS');
  await agent('s1').put('/team/api/activities/'+one.id+'/checklist').set('Origin',origin).send({version:1,steps:one.steps}).expect(409);
  r=await agent('s1').patch('/team/api/activities/'+one.id+'/status').set('Origin',origin).send({version:2,status:'DONE'}).expect(200);
  r=await agent('s1').patch('/team/api/activities/'+one.id+'/status').set('Origin',origin).send({version:3,status:'OPEN'}).expect(200);assert.equal(r.body.data.completedAt,null);
  assert.ok((await agent('s1').get('/team/api/activities/'+two.id)).body.data.steps.every((s:any)=>!s.done));
 });
 await t.test('Comments, private photo, persistence and read notifications remain scoped',async()=>{
  await agent('s2').post('/team/api/activities/'+task.id+'/comments').set('Origin',origin).send({body:'Siap dikerjakan'}).expect(201);
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
  await agent('s1').post('/team/api/activities/'+task.id+'/attachments').set('Origin',origin).attach('file',Buffer.from('<svg/>'),{filename:'bad.svg',contentType:'image/png'}).expect(400);
  await agent('s1').post('/team/api/activities/'+task.id+'/attachments').set('Origin',origin).attach('file',Buffer.alloc(2*1024*1024+1),{filename:'large.png',contentType:'image/png'}).expect(413);
  const p=(await agent('s2').post('/team/api/activities/'+task.id+'/attachments').set('Origin',origin).attach('file',png,{filename:'foto.png',contentType:'image/png'}).expect(201)).body.data;
  await agent('s1').get('/team/api/attachments/'+p.id).expect('Content-Type',/image\/png/).expect(200);await agent('s3').get('/team/api/attachments/'+p.id).expect(404);
  const d=(await agent('s1').get('/team/api/activities/'+task.id)).body.data;assert.equal(d.comments[0].body,'Siap dikerjakan');assert.equal(d.attachments.length,1);assert.equal(d.attachments[0].storageKey,undefined);
  const ns=(await agent('s1').get('/team/api/notifications')).body;assert.ok(ns.unread>0);const id=ns.data.find((n:any)=>n.type==='COMMENT').id;
  await agent('s3').post('/team/api/notifications/read').set('Origin',origin).send({ids:[id]}).expect(200);assert.equal((await db.notification.findUnique({where:{id}}))!.readAt,null);
  await agent('s1').post('/team/api/notifications/read').set('Origin',origin).send({ids:[id]}).expect(200);assert.ok((await db.notification.findUnique({where:{id}}))!.readAt);
 });
 await t.test('Dashboard reflects records, pagination, WIB dates and CSV safe cells',async()=>{
  const s=(await agent('o').get('/team/api/dashboard/summary?period=all').expect(200)).body.data;
  assert.equal(s.tasks,await db.activity.count({where:{workspace:'PILOT',type:'TASK',status:{not:'DONE'}}}));assert.equal(s.done,2);
  assert.equal((await agent('s3').get('/team/api/dashboard/summary?period=all')).body.data.tasks,0);
  await create('o',{title:'Sampel pagination'});const l=(await agent('o').get('/team/api/activities?pageSize=5&sort=dueAt&direction=asc')).body;assert.equal(l.data.length,5);assert.ok(l.meta.total>5);const page2=(await agent('o').get('/team/api/activities?pageSize=5&page=2&sort=dueAt&direction=asc')).body;assert.ok(page2.data.length>0);assert.ok(!page2.data.some((a:any)=>l.data.some((b:any)=>a.id===b.id)));
  await agent('o').get('/team/api/activities?period=custom&from=2026-02-31&to=2026-03-03').expect(400);
  const c=await create('o',{title:' =HYPERLINK("test")'});assert.ok(c.id);
  const csv=await agent('o').get('/team/api/reports/export').expect(200);assert.match(csv.text,/'=HYPERLINK/);
  await db.activity.update({where:{id:c.id},data:{createdAt:new Date('2025-01-01T00:00:00Z'),status:'DONE',completedAt:new Date()}});const done=(await agent('o').get('/team/api/activities?status=DONE&period=today')).body;assert.ok(done.data.some((a:any)=>a.id===c.id));const active=(await agent('o').get('/team/api/activities?status=ACTIVE')).body;assert.ok(active.data.every((a:any)=>a.status!=='DONE'));
  assert.equal(wibDate(new Date('2026-11-17T18:00:00Z')),'2026-11-18');assert.equal(periodRange('today',undefined,undefined,new Date('2026-11-17T18:00:00Z'))!.gte.toISOString(),'2026-11-17T17:00:00.000Z');
 });
 await t.test('Owner-only management, fresh role, activation code once, orphan guards and self protection',async()=>{
  await agent('lead').post('/team/api/outlets').set('Origin',origin).send({name:'Other',code:'other'}).expect(403);
  const newOutlet=(await agent('o').post('/team/api/outlets').set('Origin',origin).send({name:'New outlet',code:'new'}).expect(201)).body.data;
  assert.ok((await agent('o').get('/team/api/bootstrap')).body.data.outlets.some((o:any)=>o.id===newOutlet.id));
  await agent('o').patch('/team/api/outlets/h').set('Origin',origin).send({name:'Huis',code:'huis',active:false,version:1}).expect(409);
  await agent('o').patch('/team/api/users/o').set('Origin',origin).send({name:'Owner',username:'owner',role:'STAFF',state:'ACTIVE',outletIds:['h'],version:1}).expect(400);
  const m=(await agent('o').post('/team/api/users').set('Origin',origin).send({name:'New staff',username:'newstaff',role:'STAFF',outletIds:['h']}).expect(201)).body.data;
  const code=(await agent('o').post('/team/api/users/'+m.id+'/code').set('Origin',origin).send({version:1}).expect(200)).body.code;
  const a=await login('newpos');assert.equal((await a.get('/team/api/auth/me')).body.requiresActivation,true);await a.get('/team/api/activities').expect(403);
  await a.post('/team/api/auth/activate').set('Origin',origin).send({code}).expect(200);assert.equal((await a.get('/team/api/bootstrap')).body.data.user.role,'STAFF');
  const b=await login('anotherpos');await b.post('/team/api/auth/activate').set('Origin',origin).send({code}).expect(400);
  await agent('o').patch('/team/api/users/s1').set('Origin',origin).send({name:'Staff one',username:'staffone',role:'STAFF',state:'SUSPENDED',outletIds:['h'],version:1}).expect(409);
  await db.user.update({where:{id:'lead'},data:{role:'STAFF'}});await agent('lead').patch('/team/api/activities/'+task.id+'/status').set('Origin',origin).send({version:task.version,status:'DONE'}).expect(403);await db.user.update({where:{id:'lead'},data:{role:'LEADER'}});
 });
 await t.test('Demo seed idempotent and fully separate from pilot',async()=>{
  const before=await db.activity.count({where:{workspace:'PILOT'}});await seedDemo(db);await seedDemo(db);assert.equal(await db.activity.count({where:{workspace:'PILOT'}}),before);assert.equal(await db.activity.count({where:{workspace:'DEMO'}}),7);
  await agent('s1').get('/team/api/bootstrap').set('x-foru-mode','demo').expect(403);
  const d=(await agent('o').get('/team/api/activities').set('x-foru-mode','demo').expect(200)).body;assert.ok(d.data.every((a:any)=>a.workspace==='DEMO'));
  await agent('o').get('/team/api/activities/'+task.id).set('x-foru-mode','demo').expect(404);
 });
 await stockRequestTests(t,db,agent,origin);
 await trashTests(t,db,agent,origin,cfg);
 await taskTeamTests(t,db,agent,origin,cfg);
 await taskArchiveTests(t,db,agent,origin);
 await t.test('Legacy cookie remains valid; logout works during POS outage',async()=>{
  const raw=randomBytes(32).toString('base64url');await db.session.create({data:{posUserId:'s1',userId:'s1',legacyTokenHash:hash(raw),sealedPosToken:seal('test-token:s1',cfg.key),expiresAt:new Date(Date.now()+60000)}});
  await request(app).get('/team/api/bootstrap').set('Cookie','foru_team_session='+raw).expect(200);
  const a=await login('s3');outage=true;await a.get('/team/api/bootstrap').expect(503);await a.post('/team/api/auth/logout').set('Origin',origin).send({}).expect(200);outage=false;await a.get('/team/api/bootstrap').expect(401);
 });
 await t.test('Scheduled reminders/escalation/digest deduplicate, push retries and expiration are guarded',async()=>{
  await db.activity.update({where:{id:task.id},data:{dueAt:new Date(Date.now()-7200000)}});
  await db.automationSetting.create({data:{workspace:'PILOT',remindersEnabled:true,escalationEnabled:true,digestEnabled:true,digestHour:0,digestMinute:0}});
  let sent=0,status=201;const jobs=createJobs(db,cfg,async()=>true,async()=>{sent++;return new Response(null,{status});});
  await jobs.run('test');const count=await db.notification.count();await jobs.run('test');assert.equal(await db.notification.count(),count);assert.equal(await db.dailyReport.count(),1);assert.equal(await db.notification.count({where:{type:'ESCALATION',recipientId:'lead'}}),1);
  // The delivery assertions below exercise a new notification in an empty unread queue.
  await db.notification.updateMany({where:{recipientId:'s2',readAt:null},data:{readAt:new Date()}});
  const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);const sub=await db.pushSubscription.create({data:{userId:'s2',endpoint:'https://fcm.googleapis.com/fcm/send/test-only',endpointHash:'test',p256dh:encode64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:randomBytes(16).toString('base64url'),deviceName:'Test',createdAt:new Date(Date.now()-1000)}});
  await db.notificationPreference.upsert({where:{userId:'s2'},create:{userId:'s2',pushEnabled:true},update:{pushEnabled:true}});
  const n=await db.notification.create({data:{workspace:'PILOT',recipientId:'s2',type:'UPDATE',isTest:true,text:'Test only'}});await jobs.dispatch();assert.equal(sent,1);assert.equal((await db.pushDelivery.findFirst({where:{notificationId:n.id}}))!.state,'SENT');await jobs.dispatch();assert.equal(sent,1);
  status=503;const retry=await db.notification.create({data:{workspace:'PILOT',recipientId:'s2',type:'UPDATE',isTest:true,text:'Retry'}});await jobs.dispatch();assert.equal((await db.pushDelivery.findFirst({where:{notificationId:retry.id}}))!.state,'PENDING');
  await db.pushDelivery.updateMany({where:{notificationId:retry.id},data:{availableAt:new Date(0)}});status=410;await jobs.dispatch();assert.equal((await db.pushSubscription.findUnique({where:{id:sub.id}}))!.enabled,false);
  assert.equal(quietUntil({quietEnabled:true,quietStart:1320,quietEnd:420},new Date('2026-11-18T16:00:00Z'))!.toISOString(),'2026-11-19T00:00:00.000Z');
 });
});

test('Personal assigned work on isolated database',async t=>{await myTodoTests(t,db,agent,origin);});

test('MCP Task Management on the shared isolated database',async t=>{await mcpTests(t,app,db,agent,origin);});

test('WhatsApp task outbox with a mock provider only',async t=>{await whatsappTests(t,db,cfg,pos,origin);});

test('WhatsApp action events with a mock provider only',async t=>{await whatsappActionTests(t,db,cfg,pos,origin);});

test('Daily group summary with synthetic data and mock provider only',async t=>{await dailyWhatsAppTests(t,db,cfg,pos,origin);});

test('Web Push encrypted payload roundtrip, VAPID signature and endpoint allowlist',async()=>{
 const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),pub=new Uint8Array(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth=randomBytes(16),b=await encryptPush('test content',{p256dh:encode64(pub),auth:encode64(auth)}),sender=b.slice(21,86),key=await crypto.subtle.importKey('raw',sender,{name:'ECDH',namedCurve:'P-256'},false,[]),shared=await crypto.subtle.deriveBits({name:'ECDH',public:key},receiver.privateKey,256),keys=await encryptionKeys(shared,auth,b.slice(0,16),pub,sender),aes=await crypto.subtle.importKey('raw',keys.key,'AES-GCM',false,['decrypt']),plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:keys.nonce},aes,b.slice(86)));
 assert.equal(new TextDecoder().decode(plain.slice(0,-1)),'test content');assert.equal(plain.at(-1),2);
 const header=await vapidHeader('https://fcm.googleapis.com/test',{FORU_VAPID_PUBLIC_KEY:cfg.vapidPublic,FORU_VAPID_PRIVATE_KEY:cfg.vapidPrivate,FORU_SITE_ORIGIN:origin}),jwt=header.split('t=')[1].split(',')[0],parts=jwt.split('.');assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pair.publicKey,decode64(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])));
 for(const endpoint of ['http://fcm.googleapis.com/a','https://fcm.googleapis.com.attacker.test/a','https://127.0.0.1/a','https://fcm.googleapis.com:444/a'])assert.throws(()=>validateEndpoint(endpoint));
});
