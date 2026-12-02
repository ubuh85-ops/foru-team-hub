import {test} from 'node:test';
import assert from 'node:assert/strict';
import {actionMessage} from '../src/whatsapp/message.js';
import {loginTarget} from '../../web/src/navigation.js';

test('Action messages include source-specific links, Jakarta deadline, partial quantities and omit unavailable fields',()=>{
 const bare={title:'Cek bahan',picName:'Demo',description:''};
 for(const event of ['ACTIVITY_ASSIGNED','CHECKLIST_ASSIGNED','MENTION']){
  const message=actionMessage(event,bare,{taskId:'item id',stockRequestId:null},'https://foru.test/team/');
  const url=new URL(message.split('\n\n').find(s=>s.startsWith('https:'))!);assert.equal(url.pathname,'/team/');assert.equal(url.searchParams.get('item'),'item id');assert.ok(!message.includes('Deadline:'));assert.ok(!message.includes('Outlet:'));assert.ok(!message.includes('undefined'));
 }
 const message=actionMessage('STOCK_REQUEST_RECEIVED',{...bare,outlet:'Huis',quantity:3,remaining:2,unit:'kg',number:'REQ-000001',dueAt:'2026-12-01T18:00:00Z'},{taskId:null,stockRequestId:'request id'},'https://foru.test/team/');
 assert.ok(message.includes('Sisa kebutuhan: 2 kg'));assert.ok(message.includes('2 Desember 2026'));assert.ok(message.includes('WIB'));assert.ok(message.includes('request=request+id'));assert.ok(!message.includes('item='));
});
test('Login preserves task/request links and rejects external or unexpected redirect targets',()=>{
 for(const path of ['/?item=abc','/?request=xyz','/my-todo?task=abc','/stock?request=id'])assert.equal(loginTarget(path),path);
 for(const path of [null,'https://evil.test','//evil.test','/\\evil.test','/login?next=x','/../login','/missing','/\n/evil.test'])assert.equal(loginTarget(path),'/');
});
