import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
export async function taskArchiveTests(t:TestContext,db:PrismaClient,agent:(name:string)=>ReturnType<typeof request.agent>,origin:string){
 let row:any;
 const title='UJI archive outlet selesai',filter='q='+encodeURIComponent(title);
 const list=async(name:string,query:string)=>(await agent(name).get('/team/api/activities?'+query).expect(200)).body;
 await t.test('Completed task automatically leaves active task/activity lists and appears in scoped archive',async()=>{
  row=(await agent('s1').post('/team/api/activities').set('Origin',origin).send({type:'TASK',title,outletId:'h',picId:'s1',memberIds:['s2'],dueAt:new Date(Date.now()+172800000).toISOString(),checklist:['Periksa bahan']}).expect(201)).body.data;
  await agent('s2').post('/team/api/activities/'+row.id+'/comments').set('Origin',origin).send({body:'Catatan tetap tersimpan di arsip.'}).expect(201);
  row=(await agent('s1').put('/team/api/activities/'+row.id+'/checklist').set('Origin',origin).send({version:row.version,steps:row.steps.map((s:any)=>({...s,done:true}))}).expect(200)).body.data;
  row=(await agent('s1').patch('/team/api/activities/'+row.id+'/status').set('Origin',origin).send({version:row.version,status:'DONE'}).expect(200)).body.data;
  assert.equal(row.status,'DONE');assert.ok(row.completedAt);
  for(const q of ['type=TASK&'+filter,filter]){const result=await list('s1',q);assert.equal(result.meta.total,0);assert.equal(result.data.length,0);}
  for(const q of ['type=TASK&archived=true&'+filter,'type=TASK&status=DONE&'+filter]){const result=await list('s1',q);assert.equal(result.meta.total,1);assert.equal(result.data[0].id,row.id);}
  assert.equal((await list('s3','type=TASK&archived=true&'+filter)).meta.total,0);
  assert.equal((await list('s1','type=TASK&archived=true&status=OPEN&'+filter)).meta.total,0);
  assert.equal((await list('s1','type=TASK&archived=true&picId=s2&'+filter)).meta.total,1);
  assert.equal((await agent('s1').get('/team/api/dashboard/recent?period=all').expect(200)).body.data.some((a:any)=>a.id===row.id),false);
 });
 await t.test('Task archive counts, search, reports and CSV retain completion and history',async()=>{
  const counts=(await agent('s1').get('/team/api/activities/task-summary?'+filter).expect(200)).body.data;assert.deepEqual(counts,{OPEN:0,IN_PROGRESS:0,DONE:1});
  const report=(await agent('o').get('/team/api/reports?type=TASK&'+filter).expect(200)).body.data;assert.ok(report.byType.some((g:any)=>g.type==='TASK'&&g.status==='DONE'&&g._count._all===1));
  const csv=await agent('o').get('/team/api/reports/export?type=TASK&'+filter).expect(200);assert.ok(csv.text.includes(title));assert.ok(csv.text.includes('DONE'));
  const detail=(await agent('s2').get('/team/api/activities/'+row.id).expect(200)).body.data;assert.equal(detail.comments.length,1);assert.equal(detail.steps[0].done,true);assert.ok(detail.history.some((log:any)=>log.action==='COMPLETED'));
  const summary=(await agent('o').get('/team/api/dashboard/summary?period=all').expect(200)).body.data;assert.ok(summary.done>=1);
 });
 await t.test('Reopen returns task to active; trash and restore keep completed task in archive',async()=>{
  row=(await agent('s1').patch('/team/api/activities/'+row.id+'/status').set('Origin',origin).send({version:row.version,status:'OPEN'}).expect(200)).body.data;
  assert.equal((await list('s1','type=TASK&'+filter)).meta.total,1);assert.equal((await list('s1','type=TASK&archived=true&'+filter)).meta.total,0);
  row=(await agent('s1').patch('/team/api/activities/'+row.id+'/status').set('Origin',origin).send({version:row.version,status:'DONE'}).expect(200)).body.data;
  await agent('s1').delete('/team/api/trash/activity/'+row.id).set('Origin',origin).send({version:row.version}).expect(200);
  assert.equal((await list('s1','type=TASK&archived=true&'+filter)).meta.total,0);
  const deleted=await db.activity.findUniqueOrThrow({where:{id:row.id}});
  await agent('s1').post('/team/api/trash/activity/'+row.id+'/restore').set('Origin',origin).send({version:deleted.version}).expect(200);
  assert.equal((await list('s1','type=TASK&'+filter)).meta.total,0);assert.equal((await list('s1','type=TASK&archived=true&'+filter)).meta.total,1);
  const detail=(await agent('s1').get('/team/api/activities/'+row.id).expect(200)).body.data;assert.equal(detail.comments.length,1);assert.ok(detail.history.some((log:any)=>log.action==='REOPENED'));assert.ok(detail.history.some((log:any)=>log.action==='RESTORED'));
 });
 await t.test('Previously completed general tasks appear without backfill while keeping private access',async()=>{
  const existing=await db.activity.create({data:{id:'task-archive-existing',workspace:'PILOT',type:'TASK',title:'UJI archive existing private',normalizedTitle:'uji archive existing private',outletId:null,picId:'s1',createdById:'s2',status:'DONE',completedAt:new Date(Date.now()-3600000),dueAt:new Date(Date.now()+172800000),members:{create:{userId:'s3'}}}});
  const q='type=TASK&archived=true&q='+encodeURIComponent(existing.title);
  for(const who of ['s1','s2','s3','o'])assert.equal((await list(who,q)).meta.total,1);
  assert.equal((await list('lead',q)).meta.total,0);await agent('lead').get('/team/api/activities/'+existing.id).expect(404);
  assert.equal((await list('s3',q+'&outletId=__general__')).meta.total,1);
  const unchanged=await db.activity.findUniqueOrThrow({where:{id:existing.id}});assert.equal(unchanged.version,existing.version);assert.equal(unchanged.archivedAt,null);assert.equal(unchanged.updatedAt.toISOString(),existing.updatedAt.toISOString());
 });
}
