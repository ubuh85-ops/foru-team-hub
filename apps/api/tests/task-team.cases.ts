import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
import {randomBytes} from 'node:crypto';
import {createJobs} from '../src/push.js';
import {encode64} from '../src/lib/webpush.mjs';
import type {Config} from '../src/config.js';
export async function taskTeamTests(t:TestContext,db:PrismaClient,agent:(name:string)=>ReturnType<typeof request.agent>,origin:string,cfg:Config){
 let row:any,photoId:string;
 const input={type:'TASK',title:'UJI tim umum privat',outletId:null,picId:'s1',memberIds:['s3'],priority:'URGENT',dueAt:new Date(Date.now()+172800000).toISOString(),description:'Persiapan lintas outlet',checklist:['Cek bahan','Siapkan alat']};
 const detail=async(name:string,id=row.id)=>(await agent(name).get('/team/api/activities/'+id).expect(200)).body.data;
 const steps=(name:string,items:any[])=>agent(name).put('/team/api/activities/'+row.id+'/checklist').set('Origin',origin).send({version:row.version,steps:items});
 const status=(name:string,value:string)=>agent(name).patch('/team/api/activities/'+row.id+'/status').set('Origin',origin).send({version:row.version,status:value});
 await t.test('General tasks are private to creator, primary PIC, members and Owner across all read surfaces',async()=>{
  row=(await agent('s2').post('/team/api/activities').set('Origin',origin).send(input).expect(201)).body.data;assert.equal(row.outletId,null);assert.equal(row.members[0].userId,'s3');assert.deepEqual(row.progress,{done:0,total:2,percent:0});
  for(const name of ['s1','s2','s3','o'])await detail(name);await agent('lead').get('/team/api/activities/'+row.id).expect(404);
  for(const path of ['activities?type=TASK','dashboard/recent?period=all','dashboard/deadlines','activities?type=TASK&q=UJI%20tim%20umum']){const list=(await agent('lead').get('/team/api/'+path).expect(200)).body.data;assert.ok(!list.some((a:any)=>a.id===row.id));}
  const outsiderReport=await agent('lead').get('/team/api/reports/export?period=all').expect(200);assert.ok(!outsiderReport.text.includes(row.title));const ownerReport=await agent('o').get('/team/api/reports/export?period=all').expect(200);assert.ok(ownerReport.text.includes(row.title));assert.ok(ownerReport.text.includes('Umum'));
  const general=(await agent('s3').get('/team/api/activities?type=TASK&outletId=__general__').expect(200)).body.data;assert.ok(general.some((a:any)=>a.id===row.id));const memberFilter=(await agent('o').get('/team/api/activities?type=TASK&picId=s3').expect(200)).body.data;assert.ok(memberFilter.some((a:any)=>a.id===row.id));
  assert.ok(await db.notification.findFirst({where:{activityId:row.id,recipientId:'s1',type:'ASSIGNMENT'}}));assert.ok(await db.notification.findFirst({where:{activityId:row.id,recipientId:'s3',type:'ASSIGNMENT'}}));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');photoId=(await agent('s2').post('/team/api/activities/'+row.id+'/attachments').set('Origin',origin).attach('file',png,{filename:'privat.png',contentType:'image/png'}).expect(201)).body.data.id;await agent('s3').get('/team/api/attachments/'+photoId).expect(200);await agent('lead').get('/team/api/attachments/'+photoId).expect(404);
 });
 await t.test('Mention picker and server restrict recipients to current readers and deduplicate mentions',async()=>{
  const candidates=(await agent('s2').get('/team/api/activities/'+row.id+'/mention-candidates').expect(200)).body.data;assert.ok(candidates.some((p:any)=>p.id==='s3'));assert.ok(!candidates.some((p:any)=>p.id==='lead'));await agent('lead').get('/team/api/activities/'+row.id+'/mention-candidates').expect(404);
  const mentioned=await db.user.findUniqueOrThrow({where:{id:'s3'}}),outsider=await db.user.findUniqueOrThrow({where:{id:'lead'}});
  await agent('s2').post('/team/api/activities/'+row.id+'/comments').set('Origin',origin).send({body:'@'+outsider.username+' tidak boleh'}).expect(400);
  const before=await db.notification.count({where:{activityId:row.id,recipientId:'s3',type:'MENTION'}});
  await agent('s2').post('/team/api/activities/'+row.id+'/comments').set('Origin',origin).send({body:'@'+mentioned.username+' siapkan bahan. @'+mentioned.username+' kabari di sini.'}).expect(201);
  assert.equal(await db.notification.count({where:{activityId:row.id,recipientId:'s3',type:'MENTION'}}),before+1);const a=await detail('s3');assert.equal(a.comments[0].mentions.length,1);assert.equal(a.comments[0].mentions[0].userId,'s3');
  assert.ok((await agent('s3').get('/team/api/notifications')).body.data.some((n:any)=>n.activityId===row.id&&n.type==='MENTION'));
 });
 await t.test('Checklist PIC permissions, automatic progress and primary PIC completion are enforced',async()=>{
  await steps('s2',row.steps.map((s:any,i:number)=>({...s,picId:i===0?'s3':'lead'}))).expect(400);
  row=(await steps('s2',row.steps.map((s:any,i:number)=>({...s,picId:i===0?'s3':'s1'}))).expect(200)).body.data;
  assert.ok(await db.notification.findFirst({where:{activityId:row.id,recipientId:'s3',type:'ASSIGNMENT',text:{contains:'Checklist'}}}));
  await steps('s2',row.steps.map((s:any)=>({...s,done:true}))).expect(403);
  await steps('s3',row.steps.map((s:any)=>({...s,done:true}))).expect(403);
  row=(await steps('s3',row.steps.map((s:any,i:number)=>({...s,done:i===0}))).expect(200)).body.data;assert.equal(row.progress.percent,50);assert.equal(row.status,'IN_PROGRESS');
  await status('s2','DONE').expect(403);await status('o','DONE').expect(403);await status('s1','DONE').expect(400);
  row=(await steps('s1',row.steps.map((s:any)=>({...s,done:true}))).expect(200)).body.data;assert.equal(row.progress.percent,100);row=(await status('s1','DONE').expect(200)).body.data;assert.equal(row.status,'DONE');assert.ok(row.completedAt);
  await steps('s3',row.steps).expect(403);row=(await status('s1','OPEN').expect(200)).body.data;assert.equal(row.completedAt,null);
  const reused=(await agent('s2').post('/team/api/activities').set('Origin',origin).send({...input,title:'UJI salinan umum',checklist:row.steps.map((s:any)=>s.label)}).expect(201)).body.data;assert.equal(reused.progress.percent,0);assert.ok(reused.steps.every((s:any)=>!s.done&&s.picId===null&&s.note===''));
 });
 await t.test('Member removal revokes access immediately and primary PIC transfer can remove own access safely',async()=>{
  row=(await agent('s2').patch('/team/api/activities/'+row.id).set('Origin',origin).send({...input,version:row.version,memberIds:[]}).expect(200)).body.data;assert.equal(row.members.length,0);assert.ok(row.steps.every((s:any)=>s.picId!=='s3'));await agent('s3').get('/team/api/activities/'+row.id).expect(404);await agent('s3').get('/team/api/attachments/'+photoId).expect(404);assert.ok(!(await agent('s3').get('/team/api/notifications')).body.data.some((n:any)=>n.activityId===row.id));
  row=(await agent('s1').patch('/team/api/activities/'+row.id).set('Origin',origin).send({...input,version:row.version,picId:'s3',memberIds:[]}).expect(200)).body.data;assert.equal(row.canView,false);await agent('s1').get('/team/api/activities/'+row.id).expect(404);await detail('s3');await detail('s2');await detail('o');
 });
 await t.test('Outlet tasks require eligible active team; template reuse supports general tasks and status counters',async()=>{
  await agent('s1').post('/team/api/activities').set('Origin',origin).send({...input,outletId:'h'}).expect(400);
  await agent('s1').post('/team/api/activities').set('Origin',origin).send({...input,memberIds:['demo-ari']}).expect(400);
  await agent('s1').post('/team/api/activities').set('Origin',origin).send({...input,type:'PURCHASE_REQUEST',purchase:{quantity:1,unit:'pcs'}}).expect(400);
  const outlet=(await agent('s1').post('/team/api/activities').set('Origin',origin).send({...input,title:'UJI task outlet',outletId:'h',memberIds:['s2','s1','s2']}).expect(201)).body.data;assert.equal(outlet.members.length,1);await detail('lead',outlet.id);await agent('s3').get('/team/api/activities/'+outlet.id).expect(404);
  const template=(await agent('s2').post('/team/api/templates').set('Origin',origin).send({title:'UJI template umum',category:'event',outletIds:['h'],steps:[{label:'Siapkan meja'}]}).expect(201)).body.data;
  const snap=(await agent('s2').post('/team/api/activities').set('Origin',origin).send({...input,title:'UJI umum dari template',checklist:undefined,templateId:template.id,templateVersion:template.version}).expect(201)).body.data;assert.equal(snap.steps.length,1);assert.equal(snap.steps[0].picId,null);
  const counts=(await agent('lead').get('/team/api/activities/task-summary?q=UJI%20tim%20umum').expect(200)).body.data;assert.equal(counts.OPEN+counts.IN_PROGRESS+counts.DONE,0);
  await agent('s1').get('/team/api/activities/task-people?outletId=b').expect(403);
 });
 await t.test('General task trash keeps privacy and history; push suppresses notifications for a nonparticipant',async()=>{
  await agent('lead').delete('/team/api/trash/activity/'+row.id).set('Origin',origin).send({version:row.version}).expect(404);
  await agent('s2').delete('/team/api/trash/activity/'+row.id).set('Origin',origin).send({version:row.version}).expect(200);const deleted=await db.activity.findUniqueOrThrow({where:{id:row.id}});const privateTrash=(await agent('lead').get('/team/api/trash').expect(200)).body.data;assert.ok(!privateTrash.some((a:any)=>a.id===row.id));assert.ok((await agent('s2').get('/team/api/trash')).body.data.some((a:any)=>a.id===row.id));
  await agent('s2').post('/team/api/trash/activity/'+row.id+'/restore').set('Origin',origin).send({version:deleted.version}).expect(200);row=await detail('s2');assert.ok(row.history.some((l:any)=>l.action==='RESTORED'));assert.equal(row.attachments.length,1);assert.equal(row.comments.length,1);
  const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']),sub=await db.pushSubscription.create({data:{userId:'lead',endpoint:'https://fcm.googleapis.com/fcm/send/private-task-test',endpointHash:'private-task-test',p256dh:encode64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:randomBytes(16).toString('base64url'),deviceName:'Private task test'}});await db.notificationPreference.upsert({where:{userId:'lead'},create:{userId:'lead',pushEnabled:true},update:{pushEnabled:true}});
  const invalid=await db.notification.create({data:{workspace:'PILOT',recipientId:'lead',activityId:row.id,type:'MENTION',text:'Must not be delivered'}});let sent=0;const jobs=createJobs(db,cfg,async()=>true,async()=>{sent++;return new Response(null,{status:201});});await jobs.dispatch();assert.equal(sent,0);assert.equal((await db.pushDelivery.findFirstOrThrow({where:{notificationId:invalid.id}})).state,'SUPPRESSED');assert.ok(!(await agent('lead').get('/team/api/notifications')).body.data.some((n:any)=>n.id===invalid.id));await db.pushSubscription.update({where:{id:sub.id},data:{enabled:false}});await db.notificationPreference.update({where:{userId:'lead'},data:{pushEnabled:false}});
 });
}
