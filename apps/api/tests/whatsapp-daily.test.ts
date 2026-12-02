import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {dailyWindow} from '../src/whatsapp/daily-summary.js';
import {loadWhatsAppConfig} from '../src/whatsapp/config.js';
import {createWhatsAppBridge} from '../src/whatsapp/bridge.js';

test('Daily summary uses Jakarta calendar boundaries and validates group configuration',()=>{
 const day=dailyWindow(new Date('2026-12-01T17:00:00Z'));assert.equal(day.date,'2026-12-02');assert.equal(day.start.toISOString(),'2026-12-01T17:00:00.000Z');assert.equal(day.end.toISOString(),'2026-12-02T17:00:00.000Z');
 for(const env of [{WHATSAPP_DAILY_GROUP_ID:'+6281234567890',WHATSAPP_DAILY_GROUP_NAME:'Demo'},{WHATSAPP_DAILY_GROUP_ID:'120@g.us'},{WHATSAPP_DAILY_GROUP_NAME:'Demo'}])assert.throws(()=>loadWhatsAppConfig('https://foru.test/team/',env));
});
test('Private bridge allows only the explicitly configured group and keeps group submission idempotent',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'foru-daily-group-')),token='synthetic-token-'.repeat(4),group='120363000000000000@g.us';let sent=0;
 const server=createWhatsAppBridge({health:async()=>({reachable:true,channelReady:true}),send:async()=>{sent++;return {status:'SENT',messageId:'mock-group',response:{}};}},token,dir,[group]);
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+(server.address() as {port:number}).port;
 const send=(to:string)=>fetch(base+'/v1/messages',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({to,key:'daily-test',message:'Synthetic only'})});
 try{assert.equal((await send('120363000000000001@g.us')).status,403);assert.equal(sent,0);assert.equal((await send(group)).status,200);assert.equal((await send(group)).status,200);assert.equal(sent,1);}finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});}
});
