import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizeWhatsAppNumber,taskMessage} from '../src/whatsapp/message.js';
import {loadWhatsAppConfig} from '../src/whatsapp/config.js';
import {OpenClawWhatsAppProvider,parseSubmission,type WhatsAppProvider} from '../src/whatsapp/provider.js';
import {createWhatsAppBridge} from '../src/whatsapp/bridge.js';

const cfg=loadWhatsAppConfig('https://foru.test/team/',{});
test('WhatsApp normalizes Indonesian and international phones and rejects invalid destinations',()=>{
 for(const value of ['0812 3456 7890','6281234567890','+62 (812) 3456-7890','81234567890'])assert.equal(normalizeWhatsAppNumber(value),'+6281234567890');
 for(const value of ['1234','+62812','abc','081234567890 ext 4','+6281234567890@g.us'])assert.throws(()=>normalizeWhatsAppNumber(value));
 assert.equal(normalizeWhatsAppNumber('+1 201 555 0123'),'+12015550123');
});
test('Task message uses Jakarta time, omits missing fields and links to the existing task detail',()=>{
 const data={title:'Cek alat',description:'',outlet:null,priority:'NORMAL',dueAt:null,picName:'Pengguna Uji'};
 const bare=taskMessage(data,'task id',cfg.baseUrl);assert.ok(!bare.includes('Deadline:'));assert.ok(!bare.includes('Outlet:'));assert.ok(!bare.includes('Instruksi:'));assert.ok(bare.includes('/team/my-todo?task=task+id'));
 const dated=taskMessage({...data,dueAt:'2026-11-27T18:00:00Z',description:'Bersihkan',outlet:'Huis'},'id',cfg.baseUrl);assert.ok(dated.includes('28 November 2026'));assert.ok(dated.includes('WIB'));assert.ok(dated.includes('Instruksi:'));
});
test('OpenClaw configuration defaults off and rejects public Gateway URLs',()=>{
 assert.equal(cfg.enabled,false);assert.equal(cfg.maxRetries,3);assert.deepEqual(cfg.retrySeconds,[60,300,900]);
 assert.throws(()=>loadWhatsAppConfig(cfg.baseUrl,{OPENCLAW_GATEWAY_URL:'https://public.example.com'}));
 assert.throws(()=>loadWhatsAppConfig(cfg.baseUrl,{WHATSAPP_MAX_RETRIES:'-1'}));
 assert.throws(()=>loadWhatsAppConfig(cfg.baseUrl,{WHATSAPP_NOTIFICATION_ENABLED:'true',OPENCLAW_TRANSPORT:'gateway'}));
});
test('CLI uses an argument array and confirms only an actual provider message ID',async()=>{
 let args:string[]=[],shell:unknown;
 const provider=new OpenClawWhatsAppProvider(cfg,fetch,async(_file,input,options)=>{args=input;shell=options.shell;return {stdout:JSON.stringify({payload:{messageId:'provider-id'}})};});
 const message='$(touch /tmp/no) ; & "quoted" \nTugas';
 const result=await provider.send({to:'+6281234567890',message,key:'test'});
 assert.equal(result.status,'SENT');assert.equal(result.messageId,'provider-id');assert.equal(shell,false);
 assert.deepEqual(args,['message','send','--channel','whatsapp','--target','+6281234567890','--message',message,'--json']);
 assert.equal(parseSubmission({ok:true}).status,'UNKNOWN');assert.equal(parseSubmission({result:{details:{messageId:'actual'}}}).status,'SENT');
});
test('Ambiguous timeout never becomes an automatic retry or confirmed SENT',async()=>{
 const provider=new OpenClawWhatsAppProvider(cfg,fetch,async()=>{throw Object.assign(Error('secret and phone must not escape'),{code:'ETIMEDOUT'});});
 const result=await provider.send({to:'+6281234567890',message:'test',key:'test'});assert.equal(result.status,'UNKNOWN');assert.ok(!JSON.stringify(result).includes('secret'));
 const unavailable=new OpenClawWhatsAppProvider(cfg,fetch,async()=>{throw Object.assign(Error(),{code:'ENOENT'});});
 assert.equal((await unavailable.send({to:'+6281234567890',message:'test',key:'test'})).status,'RETRY');
 const disconnected=new OpenClawWhatsAppProvider(cfg,fetch,async()=>{throw Object.assign(Error(),{stderr:'No active WhatsApp Web listener (account: default)'});});
 assert.equal((await disconnected.send({to:'+6281234567890',message:'test',key:'test'})).status,'RETRY');
});
test('Gateway HTTP invokes only the message tool with auth, rejects redirects and preserves ambiguity',async()=>{
 const configuration={...cfg,transport:'gateway' as const,gatewayUrl:'http://gateway:18789',gatewayToken:'test-secret'};
 let captured:any;
 const mocked=async(url:any,options:any)=>{captured={url,...options};return new Response(JSON.stringify({result:{details:{messageId:'message-id'}}}),{status:200});};
 const provider=new OpenClawWhatsAppProvider(configuration,mocked as typeof fetch);
 assert.equal((await provider.send({to:'+6281234567890',message:'Uji',key:'stable'})).status,'SENT');
 const request=JSON.parse(captured.body);assert.equal(request.tool,'message');assert.equal(request.args.action,'send');assert.equal(request.args.channel,'whatsapp');assert.equal(captured.redirect,'error');
 assert.equal(captured.headers.Authorization,'Bearer test-secret');assert.equal(request.idempotencyKey,'stable');
 for(const status of [401,403,404,429,500]){
  const p=new OpenClawWhatsAppProvider(configuration,(async()=>new Response('{}',{status})) as typeof fetch);
  assert.equal((await p.send({to:'+6281234567890',message:'Uji',key:'stable'})).status,status===429?'RETRY':status===500?'UNKNOWN':'FAILED');
 }
});
test('Private bridge authenticates and keeps a durable receipt without invoking an agent',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'foru-bridge-test-')),token='test-only-'.repeat(5);let sends=0;
 const provider:WhatsAppProvider={health:async()=>({reachable:true,channelReady:true}),send:async()=>{sends++;return {status:'SENT',messageId:'confirmed-id',response:{providerAccepted:true}};}};
 const server=createWhatsAppBridge(provider,token,dir);await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=(server.address() as {port:number}).port,base='http://127.0.0.1:'+port;
 const input={key:'test-key',to:'+6281234567890',message:'Synthetic test only'};
 const send=(body:object,auth=token)=>fetch(base+'/v1/messages',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await send(input,'wrong')).status,401);
  const [a,b]=await Promise.all([send(input),send(input)]);assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(sends,1);
  assert.equal((await (await send(input)).json()).messageId,'confirmed-id');assert.equal(sends,1);
  assert.equal((await send({...input,message:'different'})).status,409);
  const ambiguous=createWhatsAppBridge({...provider,send:async()=>({status:'UNKNOWN',response:{}})},token,dir);
  await new Promise<void>(resolve=>ambiguous.listen(0,'127.0.0.1',resolve));
  const unknownUrl='http://127.0.0.1:'+(ambiguous.address() as {port:number}).port;
  const body={...input,key:'ambiguous'};await fetch(unknownUrl+'/v1/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  await new Promise<void>(resolve=>ambiguous.close(()=>resolve()));
  await send(body);assert.equal(sends,1);
 }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});}
});
