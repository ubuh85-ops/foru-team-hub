import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OpenClawGatewayWhatsAppProvider} from '../src/whatsapp/gateway-ws.js';
class FakeSocket extends EventTarget {
 requests:any[]=[];
 constructor(private readonly mode='success'){super();if(mode!=='idle')queueMicrotask(()=>this.emit({type:'event',event:'connect.challenge'}));}
 emit(frame:unknown){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(frame)}));}
 send(raw:string){
  const req=JSON.parse(raw);this.requests.push(req);
  if(req.method==='connect')queueMicrotask(()=>this.emit({type:'res',id:req.id,ok:this.mode!=='auth-fail',payload:{features:{methods:['send']}}}));
  if(req.method==='send'&&this.mode==='success')queueMicrotask(()=>this.emit({type:'res',id:req.id,ok:true,payload:{messageId:'actual-rpc-message'}}));
  if(req.method==='send'&&this.mode==='invalid')queueMicrotask(()=>this.emit({type:'res',id:req.id,ok:false,error:{code:'INVALID_REQUEST'}}));
 }
 close(){}
}
const cfg={url:'ws://127.0.0.1:18789',token:'mock-secret',timeoutMs:20};
test('Gateway RPC sends directly and carries the outbox idempotency key',async()=>{
 const socket=new FakeSocket(),provider=new OpenClawGatewayWhatsAppProvider(cfg,()=>socket);
 const result=await provider.send({to:'+6281234567890',message:'Synthetic task',key:'unique-key'});
 assert.equal(result.status,'SENT');assert.equal(result.messageId,'actual-rpc-message');
 assert.deepEqual(socket.requests.map(r=>r.method),['connect','send']);
 assert.equal(socket.requests[1].params.idempotencyKey,'unique-key');assert.equal(socket.requests[1].params.channel,'whatsapp');
 assert.deepEqual(socket.requests[0].params.scopes,['operator.write']);
});
test('Gateway health authenticates and checks capability without submitting a message',async()=>{
 const socket=new FakeSocket(),provider=new OpenClawGatewayWhatsAppProvider(cfg,()=>socket);
 assert.equal((await provider.health()).reachable,true);assert.deepEqual(socket.requests.map(r=>r.method),['connect']);
});
test('Gateway timeouts distinguish pre-submission retry from ambiguous send results',async()=>{
 const before=new OpenClawGatewayWhatsAppProvider(cfg,()=>new FakeSocket('idle'));
 assert.equal((await before.send({to:'+6281234567890',message:'Synthetic',key:'a'})).status,'RETRY');
 const after=new OpenClawGatewayWhatsAppProvider(cfg,()=>new FakeSocket('no-receipt'));
 assert.equal((await after.send({to:'+6281234567890',message:'Synthetic',key:'b'})).status,'UNKNOWN');
});
test('Gateway rejects bad credentials and public URLs without leaking secrets',async()=>{
 const provider=new OpenClawGatewayWhatsAppProvider(cfg,()=>new FakeSocket('auth-fail'));
 const result=await provider.send({to:'+6281234567890',message:'Synthetic',key:'a'});assert.equal(result.status,'FAILED');assert.ok(!JSON.stringify(result).includes(cfg.token));
 assert.throws(()=>new OpenClawGatewayWhatsAppProvider({...cfg,url:'ws://public.example.com:18789'}));
});

test('Gateway waits for a delayed provider receipt within its configured timeout',async()=>{
 const socket=new FakeSocket('no-receipt'),provider=new OpenClawGatewayWhatsAppProvider({...cfg,timeoutMs:200},()=>socket);
 const result=provider.send({to:'+6281234567890',message:'Synthetic delayed receipt',key:'delayed'});
 setTimeout(()=>socket.emit({type:'res',id:'foru-send',ok:true,payload:{messageId:'delayed-provider-id'}}),50);
 const receipt=await result;assert.equal(receipt.status,'SENT');assert.equal(receipt.messageId,'delayed-provider-id');
});
