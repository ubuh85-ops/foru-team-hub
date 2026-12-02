import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {z} from 'zod';
import type {WhatsAppConfig} from './config.js';

const run=promisify(execFile);
export type CliExecutor=(file:string,args:string[],options:{timeout:number;maxBuffer:number;shell:false})=>Promise<{stdout:string}>;
export interface Submission {status:'SENT'|'FAILED'|'RETRY'|'UNKNOWN';messageId?:string;error?:string;response:Record<string,string|number|boolean>;}
export interface WhatsAppProvider {
 send(input:{to:string;message:string;key:string}):Promise<Submission>;
 health():Promise<{reachable:boolean;channelReady:boolean|null}>;
}
const object=z.record(z.string(),z.unknown());
export function parseSubmission(raw:unknown):Submission {
 const root=object.safeParse(raw);
 if(!root.success)return {status:'UNKNOWN',error:'UNRECOGNIZED_PROVIDER_RESPONSE',response:{recognized:false}};
 const data=root.data,result=object.safeParse(data.result),payload=object.safeParse(data.payload);
 const candidates=[data,...(result.success?[result.data]:[]),...(payload.success?[payload.data]:[])];
 for(const candidate of [...candidates]){
  const nested=object.safeParse(candidate.details);if(nested.success)candidates.push(nested.data);
 }
 const id=candidates.map(c=>c.messageId).find(v=>typeof v==='string'&&v.length>0&&v.length<256);
 if(typeof id==='string')return {status:'SENT',messageId:id,response:{messageId:id,providerAccepted:true}};
 const codes=candidates.map(c=>c.code).filter(v=>typeof v==='string');
 if(codes.includes('CHANNEL_UNAVAILABLE')||codes.includes('RATE_LIMITED'))return {status:'RETRY',error:String(codes[0]),response:{code:String(codes[0]),providerAccepted:false}};
 if(codes.includes('INVALID_TARGET')||codes.includes('AUTH_FAILED')||codes.includes('POLICY_DENIED'))return {status:'FAILED',error:String(codes[0]),response:{code:String(codes[0]),providerAccepted:false}};
 return {status:'UNKNOWN',error:'SUBMISSION_UNCONFIRMED',response:{providerAccepted:false,ok:data.ok===true}};
}
export class OpenClawWhatsAppProvider implements WhatsAppProvider {
 constructor(private readonly cfg:WhatsAppConfig,private readonly fetchImpl=fetch,private readonly execute:CliExecutor=run){}
 async health(){
  try{
   if(this.cfg.transport==='cli'){
    const {stdout}=await this.execute(this.cfg.cliPath,['channels','status','--json'],{timeout:this.cfg.timeoutMs,maxBuffer:262144,shell:false});
    const data=JSON.parse(stdout) as {channelAccounts?:{whatsapp?:{connected?:boolean}[]}};
    return {reachable:true,channelReady:data.channelAccounts?.whatsapp?.some(a=>a.connected===true)??null};
   }
   const response=await this.fetchImpl(this.cfg.gatewayUrl+(this.cfg.transport==='bridge'?'/health':'/readyz'),{headers:{Authorization:'Bearer '+this.cfg.gatewayToken},signal:AbortSignal.timeout(this.cfg.timeoutMs),redirect:'error'});
   if(this.cfg.transport==='bridge'&&response.ok){
    const health=await response.json() as {reachable?:boolean;channelReady?:boolean|null};
    return {reachable:health.reachable===true,channelReady:typeof health.channelReady==='boolean'?health.channelReady:null};
   }
   return {reachable:response.ok,channelReady:null};
  }catch{return {reachable:false,channelReady:null};}
 }
 async send(input:{to:string;message:string;key:string}):Promise<Submission>{
  try{
   if(this.cfg.transport==='cli'){
    const {stdout}=await this.execute(this.cfg.cliPath,['message','send','--channel','whatsapp','--target',input.to,'--message',input.message,'--json'],{timeout:this.cfg.timeoutMs,maxBuffer:262144,shell:false});
    return parseSubmission(JSON.parse(stdout));
   }
   const bridge=this.cfg.transport==='bridge';
   const response=await this.fetchImpl(this.cfg.gatewayUrl+(bridge?'/v1/messages':'/tools/invoke'),{
    method:'POST',headers:{Authorization:'Bearer '+this.cfg.gatewayToken,'Content-Type':'application/json'},
    body:JSON.stringify(bridge?input:{tool:'message',args:{action:'send',channel:'whatsapp',target:input.to,message:input.message},idempotencyKey:input.key}),
    signal:AbortSignal.timeout(this.cfg.timeoutMs),redirect:'error'
   });
   if([400,401,403,404,429].includes(response.status))return {status:response.status===429?'RETRY':'FAILED',error:'PROVIDER_HTTP_'+response.status,response:{httpStatus:response.status,providerAccepted:false}};
   if(!response.ok){
    let errorMessage='';try{const body=await response.json() as {error?:{message?:string}};errorMessage=body.error?.message||'';}catch{/* Empty error response remains ambiguous. */}
    if(errorMessage.includes('No active WhatsApp Web listener'))return {status:'RETRY',error:'CHANNEL_UNAVAILABLE',response:{httpStatus:response.status,code:'CHANNEL_UNAVAILABLE',providerAccepted:false}};
    return {status:'UNKNOWN',error:'PROVIDER_HTTP_'+response.status,response:{httpStatus:response.status}};
   }
   return parseSubmission(await response.json());
  }catch(error){
   const e=error as {code?:string;cause?:{code?:string};stderr?:string};
   if(e.stderr?.includes('No active WhatsApp Web listener'))return {status:'RETRY',error:'CHANNEL_UNAVAILABLE',response:{code:'CHANNEL_UNAVAILABLE',providerAccepted:false}};
   const code=e.cause?.code||e.code;
   // These failures happen before submission. All other failures may follow a send.
   if(['ENOENT','EACCES','ECONNREFUSED','ENOTFOUND','EAI_AGAIN'].includes(code||''))return {status:'RETRY',error:'PROVIDER_UNAVAILABLE',response:{transportFailed:true}};
   return {status:'UNKNOWN',error:'PROVIDER_OUTCOME_UNKNOWN',response:{transportFailed:true}};
  }
 }
}
