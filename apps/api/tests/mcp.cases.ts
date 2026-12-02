import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import type {TestContext} from 'node:test';
import type {Express} from 'express';
import type {PrismaClient} from '@prisma/client';
import request from 'supertest';
import {catalog} from '../src/mcp-contracts.js';

export async function mcpTests(t:TestContext,app:Express,db:PrismaClient,agent:(u:string)=>ReturnType<typeof request.agent>,origin:string){
 const path='/team/mcp',resource=origin+path,redirect='https://chatgpt.com/connector_platform_oauth_redirect',tokens=new Map<string,string>();
 const call=async(u:string,name:string,args:Record<string,unknown>={})=>{
  const r=await request(app).post(path).set('Authorization','Bearer '+tokens.get(u)).send({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}).expect(200);
  return r.body.result.structuredContent;
 };
 const ok=async(u:string,name:string,args:Record<string,unknown>={})=>{const r=await call(u,name,args);assert.equal(r.success,true,JSON.stringify(r));return r.data;};
 await t.test('MCP discovery, per-user consent, PKCE, one-time exchange and restricted input',async()=>{
  await request(app).post(path).send({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'foru_list_outlets'}}).expect('WWW-Authenticate',/resource_metadata/).expect(401);
  const manifest=await request(app).post(path).send({jsonrpc:'2.0',id:1,method:'tools/list'}).expect(200);
  assert.equal(manifest.body.result.tools.length,28);assert.ok(manifest.body.result.tools.every((x:any)=>x.securitySchemes[0].type==='oauth2'));
  const issuer=(await request(app).get('/team/.well-known/oauth-protected-resource').expect(200)).body.authorization_servers[0];
  assert.equal((await request(app).get('/team/oauth/.well-known/openid-configuration').expect(200)).body.issuer,issuer);
  await request(app).post('/team/oauth/register').send({redirect_uris:[redirect]}).expect(201);
  for(const u of ['o','s1','s2','lead']){
   const verifier=randomBytes(45).toString('base64url'),params={response_type:'code',client_id:'foru-chatgpt',redirect_uri:redirect,resource,state:'test-state',code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')};
   const target='/team/oauth/authorize?'+new URLSearchParams(params);
   await request(app).get(target).expect(200);await agent(u).post(target).expect(403);
   const r=await agent(u).post(target).set('Origin',origin).expect(200),callback=new URL(r.text.match(/href="([^"]+)"/)![1].replaceAll('&amp;','&'));assert.equal(callback.searchParams.get('iss'),issuer);
   const token={client_id:params.client_id,redirect_uri:redirect,grant_type:'authorization_code',resource,code:callback.searchParams.get('code'),code_verifier:verifier};
   await request(app).post('/team/oauth/token').type('form').send({...token,code_verifier:'z'.repeat(43)}).expect(400);
   const grant=await request(app).post('/team/oauth/token').type('form').send(token).expect(200);tokens.set(u,grant.body.access_token);
   await request(app).post('/team/oauth/token').type('form').send(token).expect(400);
  }
  for(const method of ['initialize','tools/list']){
   const r=await request(app).post(path).set('Authorization','Bearer '+tokens.get('o')).send({jsonrpc:'2.0',id:1,method,params:{protocolVersion:'2025-11-25'}}).expect(200);
   if(method==='tools/list')assert.deepEqual(r.body.result.tools.map((x:{name:string})=>x.name),catalog.map(x=>x.name));
  }
 });
 await t.test('Read-only stock tools match the two web lists, honor outlet access and preserve records',async()=>{
  for(const name of ['foru_list_stock','foru_list_stock_requests']){
   await request(app).post(path).send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name}}).expect(401);
   assert.equal((await call('s1',name,{outlet_id:'l'})).error.code,'FORBIDDEN');
   assert.equal((await call('s1',name,{outlet_id:'unknown-outlet'})).error.code,'FORBIDDEN');
   assert.equal((await call('o',name,{status:'NO_SUCH_STATUS'})).error.code,'INVALID_STATUS');
  }

  const now=new Date('2026-01-01T00:00:00.000Z');
  for(let i=0;i<10;i++){
   const outletId=i<5?'h':'l';
   await db.activity.create({data:{
    id:'stock-mcp-'+i,type:'STOCK_ALERT',title:'MCP Uji Stok '+i,normalizedTitle:'mcp uji stok '+i,
    outletId,picId:'o',createdById:'o',dueAt:now,updatedAt:now,status:i%2===0?'OPEN':'IN_PROGRESS',
    ...(i===2?{}:{stock:{create:{condition:i%2===0?'OUT':'LOW',currentStock:i%2===0?0:1.25,minimumStock:i%2===0?null:2,unit:'kg'}}})
   }});
  }
  await db.activity.createMany({data:[
   {id:'stock-mcp-done',type:'STOCK_ALERT',title:'MCP Uji Stok selesai',normalizedTitle:'mcp uji stok selesai',outletId:'h',createdById:'o',picId:'o',dueAt:now,status:'DONE',archivedAt:now},
   {id:'stock-mcp-deleted',type:'STOCK_ALERT',title:'MCP Uji Stok dihapus',normalizedTitle:'mcp uji stok dihapus',outletId:'h',createdById:'o',picId:'o',dueAt:now,deletedAt:now},
   {id:'stock-mcp-task',type:'TASK',title:'MCP Uji Stok tugas',normalizedTitle:'mcp uji stok tugas',outletId:'h',createdById:'o'},
   {id:'stock-mcp-purchase',type:'PURCHASE_REQUEST',title:'MCP Uji Stok transaksi',normalizedTitle:'mcp uji stok transaksi',outletId:'h',createdById:'o',picId:'o',dueAt:now}
  ]});
  const newRequest={workspace:'PILOT' as const,requesterId:'s1',itemName:'MCP Uji Permintaan',requestedQuantity:2.125,unit:'kg',createdAt:now};
  await db.stockRequest.create({data:{...newRequest,id:'stock-request-mcp-partial',outletId:'h',priority:'URGENT',status:'RECEIVED',fulfillmentPicId:'lead',notes:'Catatan permintaan',deliveries:{create:{deliveredQuantity:1,receivedQuantity:0.625,deliveredById:'lead',stockInRecordedAt:now}}}});
  await db.stockRequest.createMany({data:[
   {...newRequest,id:'stock-request-mcp-huis',outletId:'h'},
   {...newRequest,id:'stock-request-mcp-lrt',outletId:'l',requesterId:'lead'},
   {...newRequest,id:'stock-request-mcp-closed',outletId:'h',status:'CLOSED',closedAt:now},
   {...newRequest,id:'stock-request-mcp-deleted',outletId:'h',deletedAt:now}
  ]});
  const state=async()=>Promise.all([
   db.activity.findMany({where:{id:{startsWith:'stock-mcp-'}},include:{stock:true},orderBy:{id:'asc'}}),
   db.stockRequest.findMany({where:{id:{startsWith:'stock-request-mcp-'}},include:{deliveries:true},orderBy:{id:'asc'}}),
   db.activityLog.count(),db.stockRequestLog.count(),db.notification.count()
  ]);
  const before=await state();
  const keyword='mcp UJI stok';
  const active=await ok('o','foru_list_stock',{keyword,limit:6});
  const next=await ok('o','foru_list_stock',{keyword,limit:6,page:2});
  const allIds=[...active.items,...next.items].map(i=>i.id);
  assert.deepEqual(allIds,Array.from({length:10},(_,i)=>'stock-mcp-'+i));
  assert.equal(active.total,10);
  assert.deepEqual(next.counts_by_outlet,active.counts_by_outlet);
  assert.equal(active.counts_by_outlet.find((o:any)=>o.outlet_id==='h').total,5);
  assert.equal(active.counts_by_outlet.find((o:any)=>o.outlet_id==='b').total,0);
  assert.equal((await ok('s1','foru_list_stock',{keyword})).counts_by_outlet.length,1);
  const webStock=(await agent('s1').get('/team/api/activities').query({type:'STOCK_ALERT',status:'ACTIVE',q:keyword}).expect(200)).body.data;
  const scoped=await ok('s1','foru_list_stock',{keyword});
  assert.deepEqual(new Set(scoped.items.map((i:any)=>i.id)),new Set(webStock.map((i:any)=>i.id)));
  for(const item of scoped.items){
   const web=webStock.find((i:any)=>i.id===item.id);
   assert.equal(item.pic_name,web.pic?.name??null);
   assert.equal(item.status,web.status);
  }
  assert.equal(scoped.items.find((i:any)=>i.id==='stock-mcp-2').quantity,null);
  assert.equal(scoped.items.find((i:any)=>i.id==='stock-mcp-0').quantity,'0');
  for(const [status,count] of [['OUT_OF_STOCK',2],['LOW_STOCK',2],['PENDING',3],['RESOLVED',1],['ALL',6]] as const){
   assert.equal((await ok('s1','foru_list_stock',{status,keyword,outlet_id:'h'})).total,count);
  }
  assert.equal((await ok('s1','foru_list_stock',{keyword:'tidak ditemukan'})).total,0);

  const requests=await ok('s1','foru_list_stock_requests');
  const webRequests=(await agent('s1').get('/team/api/stock-requests').query({pageSize:50}).expect(200)).body;
  assert.equal(requests.total,webRequests.meta.total);
  assert.deepEqual(requests.items.map((r:any)=>r.id),webRequests.data.slice(0,20).map((r:any)=>r.id));
  const partial=await ok('s1','foru_list_stock_requests',{outlet_id:'h',priority:'URGENT',status:'RECEIVED'});
  const item=partial.items.find((i:any)=>i.id==='stock-request-mcp-partial');
  const webItem=webRequests.data.find((i:any)=>i.id===item.id);
  assert.deepEqual([item.item_name,item.status,item.outlet_pic_name,item.purchase_pic_name,item.remaining_quantity],
   [webItem.itemName,webItem.status,webItem.requester.name,webItem.fulfillmentPic.name,webItem.remainingQuantity]);
  assert.deepEqual([item.quantity,item.notes,item.needed_at,item.requested_at],['2.125','Catatan permintaan',null,now.toISOString()]);
  assert.equal((await ok('s1','foru_list_stock_requests',{status:'CLOSED'})).items.some((i:any)=>i.id==='stock-request-mcp-closed'),true);
  assert.equal(requests.items.some((i:any)=>['stock-request-mcp-deleted','stock-request-mcp-closed','stock-request-mcp-lrt'].includes(i.id)),false);
  assert.equal((await ok('o','foru_list_stock_requests',{outlet_id:'l'})).items.some((i:any)=>i.id==='stock-request-mcp-lrt'),true);
  const firstRequest=await ok('s1','foru_list_stock_requests',{limit:1});
  const secondRequest=await ok('s1','foru_list_stock_requests',{limit:1,page:2});
  assert.equal(secondRequest.total,firstRequest.total);
  assert.notEqual(firstRequest.items[0].id,secondRequest.items[0].id);
  assert.deepEqual(await state(),before);
 });
 let id='',step='',v=0;
 await t.test('RicebowlKu acceptance, null defaults, atomic create, same-key retries and private access',async()=>{
  const input={idempotency_key:'launch-test',title:'Launch RicebowlKu by FORU di ShopeeFood',priority:'HIGH',checklists:['Brand identity','Dokumen merchant','Registrasi ShopeeFood','Menu','HPP','Foto produk','Packaging','Setup promo','Testing','Soft launching'].map(title=>({title}))};
  const [a,b]=await Promise.all([ok('o','foru_create_task',input),ok('o','foru_create_task',input)]);assert.equal(a.task_id,b.task_id);
  id=a.task_id;assert.equal(a.checklist_total,10);assert.equal(a.outlet_id,null);assert.equal(a.due_date,null);assert.equal(a.priority,'HIGH');assert.deepEqual(a.assigned_user_ids,[]);
  const detail=(await agent('o').get('/team/api/activities/'+id).expect(200)).body.data;assert.ok(detail.history.some((e:any)=>e.source==='MCP'&&e.requestId));assert.equal(detail.steps.length,10);
  const denied=await call('lead','foru_get_task',{task_id:id});assert.equal(denied.error.code,'TASK_NOT_FOUND');
  assert.equal((await call('o','foru_create_task',{...input,title:'Changed'})).error.code,'CONFLICT');
  const failed=await call('o','foru_create_task',{title:'Rollback atomic',notes:['@missing cek'],idempotency_key:'rollback'});assert.equal(failed.success,false);assert.equal(await db.activity.count({where:{title:'Rollback atomic'}}),0);
 });
 await t.test('Bulk retry with per-item results and WIB search',async()=>{
  const tasks=Array.from({length:10},(_,i)=>({title:'Bulk test '+i,outlet_id:'h',due_date:'2020-12-01T00:00:00+07:00',assigned_user_ids:['s1'],checklists:Array.from({length:i===0?15:0},(_,j)=>({title:'Bahan '+j}))}));
  const q={idempotency_key:'bulk10',tasks};const a=await ok('o','foru_bulk_create_tasks',q),b=await ok('o','foru_bulk_create_tasks',q);
  assert.equal(a.succeeded,10);assert.equal(a.results[0].data.checklist_total,15);assert.deepEqual(a,b);
  const mixed=await ok('o','foru_bulk_create_tasks',{idempotency_key:'mixed',tasks:[{title:'Valid mixed'},{title:''}]});assert.equal(mixed.succeeded,1);assert.equal(mixed.results[1].success,false);
  const found=await ok('s1','foru_list_tasks',{keyword:'Bulk test',overdue:true,due_from:'2020-12-01',due_to:'2020-12-01',assigned_user_ids:['s1'],limit:3});assert.equal(found.total,10);assert.equal(found.tasks.length,3);
 });
 await t.test('MCP and web share teams, checklist permissions, completion identity, notes and preferences',async()=>{
  const a=await ok('o','foru_assign_task',{task_id:id,assigned_user_ids:['s1','s2']});v=a.version;
  const stale=await call('o','foru_update_task',{task_id:id,title:'Outdated',version:v-1});assert.equal(stale.error.code,'CONFLICT');
  const added=await ok('o','foru_create_checklist',{task_id:id,title:'Kolaborasi'});step=added.checklist_id;
  await ok('o','foru_assign_checklist',{checklist_id:step,assigned_user_ids:['s1','s2']});
  await ok('o','foru_update_checklist',{checklist_id:step,title:'Cek foto',description:'Periksa file',due_date:'2026-12-01T09:00:00+07:00',sort_order:0});
  const checked=await ok('s2','foru_complete_checklist',{checklist_id:step});assert.equal(checked.task_progress,9.09);
  const rows=await ok('s2','foru_list_checklists',{task_id:id});assert.equal(rows.checklists[0].completed_by,'s2');assert.deepEqual(rows.checklists[0].assigned_user_ids,['s1','s2']);
  await ok('s2','foru_reopen_checklist',{checklist_id:step});
  const detail=(await agent('s1').get('/team/api/activities/'+id)).body.data;
  await agent('s1').patch('/team/api/activities/'+id+'/status').set('Origin',origin).send({version:detail.version,status:'OPEN'}).expect(200);
  assert.equal((await ok('o','foru_get_task',{task_id:id})).status,'TO_DO');
  await db.notificationPreference.upsert({where:{userId:'s2'},create:{userId:'s2',commentsEnabled:true},update:{commentsEnabled:true}});
  await ok('s1','foru_add_task_note',{task_id:id,body:'@s2 periksa foto'});const notes=await ok('s2','foru_list_task_notes',{task_id:id});assert.equal(notes[0].mentions[0].userId,'s2');
  assert.equal(await db.notification.count({where:{activityId:id,recipientId:'s2',type:'MENTION'}}),1);
  await db.notificationPreference.update({where:{userId:'s2'},data:{commentsEnabled:false}});
  await ok('s1','foru_add_task_note',{task_id:id,body:'@s2 catatan lagi'});assert.equal(await db.notification.count({where:{activityId:id,recipientId:'s2',type:'MENTION'}}),1);
  assert.equal((await call('o','foru_delete_checklist',{checklist_id:step})).success,false);await ok('o','foru_delete_checklist',{checklist_id:step,confirm:true});
  await ok('o','foru_unassign_task',{task_id:id,assigned_user_ids:['s2']});assert.equal((await call('s2','foru_get_task',{task_id:id})).success,false);
 });
 await t.test('Archive, reopen, report scopes, exact name resolution and existing notification tools',async()=>{
  assert.equal((await call('s1','foru_archive_task',{task_id:id})).error.code,'FORBIDDEN');
  await ok('o','foru_archive_task',{task_id:id});assert.equal((await ok('o','foru_list_tasks',{keyword:'Launch RicebowlKu'})).total,0);assert.equal((await ok('o','foru_list_tasks',{keyword:'Launch RicebowlKu',archived:true})).total,1);
  await ok('o','foru_update_task',{task_id:id,reopen:true});const reports=await ok('o','foru_task_summary',{keyword:'Bulk test'});assert.equal(reports.overdue,10);
  assert.ok((await ok('o','foru_member_workload',{keyword:'Bulk test'})).some((m:any)=>m.user_id==='s1'&&m.active===10));assert.equal((await call('s1','foru_task_summary',{})).error.code,'FORBIDDEN');
  assert.equal((await ok('o','foru_list_outlets')).some((o:any)=>o.id==='h'),true);
  await db.user.updateMany({where:{id:{in:['s1','s2']}},data:{name:'Nama kembar'}});
  assert.equal((await call('o','foru_list_members',{name:'Nama kembar',resolve:true})).error.code,'AMBIGUOUS_MEMBER');
  await ok('o','foru_notifications_status');await ok('o','foru_process_notifications',{dry_run:true});
  assert.equal((await call('s1','foru_notifications_status')).error.code,'FORBIDDEN');
  assert.equal((await call('o','foru_get_task',{task_id:'demo-weekend'})).success,false);
 });
 await t.test('Owner purges only confirmed trash using its current version',async()=>{
  const task=await ok('o','foru_create_task',{title:'Uji purge plugin',idempotency_key:'purge-example'});
  const args={id:task.task_id,kind:'activity',version:task.version,confirm:true};
  assert.equal((await call('o','foru_purge_item',args)).success,false);
  await ok('o','foru_trash_task',{task_id:task.task_id,version:task.version});
  const found=(await ok('o','foru_list_trash',{q:'Uji purge plugin'})).data;
  assert.equal(found.length,1);assert.equal(found[0].id,task.task_id);
  assert.equal((await call('o','foru_purge_item',args)).success,false);
  args.version=found[0].version;
  assert.equal((await call('lead','foru_purge_item',args)).error.code,'FORBIDDEN');
  assert.equal((await call('s1','foru_purge_item',args)).error.code,'FORBIDDEN');
  assert.equal((await call('o','foru_purge_item',{...args,confirm:false})).success,false);
  assert.equal((await ok('o','foru_purge_item',args)).purged,true);
  assert.equal((await call('o','foru_purge_item',args)).success,false);
  assert.equal((await ok('o','foru_list_trash',{q:'Uji purge plugin'})).meta.total,0);
 });
}
