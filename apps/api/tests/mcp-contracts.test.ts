import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog,contracts} from '../src/mcp-contracts.js';
import {fingerprint} from '../src/mcp-task-service.js';
test('Tool catalog publishes strict contracts and idempotency is independent of object key order',()=>{
 assert.equal(catalog.length,28);assert.equal(new Set(catalog.map(c=>c.name)).size,28);
 assert.equal(fingerprint({a:1,b:2}),fingerprint({b:2,a:1}));assert.notEqual(fingerprint([1,2]),fingerprint([2,1]));
 assert.equal(contracts.foru_create_task.safeParse({title:'Cek bar',idempotency_key:'test',actorId:'owner'}).success,false);
 assert.equal(contracts.foru_list_tasks.safeParse({limit:101}).success,false);
 assert.equal(contracts.foru_update_task.safeParse({status:'BLOCKED',task_id:'x'}).success,false);
});
test('Stock discovery matches the documented catalog and validates strict read inputs',()=>{
 const documented=JSON.parse(readFileSync(new URL('../../../docs/MCP-TOOLS.json',import.meta.url),'utf8'));
 assert.deepEqual(documented,catalog);
 for(const name of ['foru_list_stock','foru_list_stock_requests'] as const){
  const tool=catalog.find(c=>c.name===name)!;
  assert.equal(tool.annotations.readOnlyHint,true);
  assert.equal(tool.annotations.destructiveHint,false);
  assert.deepEqual(tool.securitySchemes,[{type:'oauth2',scopes:['foru.tasks']}]);
  for(const invalid of [{outlet_id:''},{page:0},{page:1.1},{page:100001},{limit:'2'},{limit:101},{workspace:'DEMO'}]){
   assert.equal(contracts[name].safeParse(invalid).success,false);
  }
 }
 assert.deepEqual(contracts.foru_list_stock.parse({}),{status:'ACTIVE',page:1,limit:20});
 assert.deepEqual(contracts.foru_list_stock_requests.parse({}),{page:1,limit:20});
 assert.equal(contracts.foru_list_stock.safeParse({keyword:'  '}).success,false);
 assert.equal(contracts.foru_list_stock_requests.safeParse({priority:'MEDIUM'}).success,false);
});
