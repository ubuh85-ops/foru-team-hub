import {internalUrl} from './config.js';
import {parseSubmission,type Submission,type WhatsAppProvider} from './provider.js';
type Input={to:string;message:string;key:string};
type Socket=Pick<WebSocket,'addEventListener'|'removeEventListener'|'send'|'close'>;
interface Connection {reachable:boolean;submission?:Submission;}

export class OpenClawGatewayWhatsAppProvider implements WhatsAppProvider {
 constructor(private readonly cfg:{url:string;token:string;timeoutMs:number},private readonly connect:(url:string)=>Socket=url=>new WebSocket(url)){
  const u=new URL(cfg.url);
  if(!['ws:','wss:'].includes(u.protocol))throw Error('Private WebSocket URL required');
  internalUrl(cfg.url.replace(/^ws/,'http'));
 }
 async health(){const result=await this.exchange();return {reachable:result.reachable,channelReady:null};}
 async send(input:Input){
  const result=await this.exchange(input);
  return result.submission??{status:'UNKNOWN' as const,error:'SUBMISSION_UNCONFIRMED',response:{}};
 }
 private exchange(input?:Input):Promise<Connection>{
  return new Promise(resolve=>{
   let socket:Socket,settled=false,submitted=false,authenticated=false;
   const finish=(submission?:Submission)=>{
    if(settled)return;settled=true;clearTimeout(timer);
    socket?.removeEventListener('message',message);socket?.removeEventListener('error',failed);socket?.removeEventListener('close',failed);
    try{socket?.close();}catch{/* Connection may not have opened. */}
    resolve({reachable:authenticated,submission});
   };
   const failed=()=>finish({status:submitted?'UNKNOWN':'RETRY',error:submitted?'PROVIDER_OUTCOME_UNKNOWN':'PROVIDER_UNAVAILABLE',response:{submitted}});
   const timer=setTimeout(failed,this.cfg.timeoutMs);
   const message=(event:Event)=>{
    let frame:any;try{frame=JSON.parse(String((event as MessageEvent).data));}catch{return;}
    if(frame.type==='event'&&frame.event==='connect.challenge'&&!authenticated){
     socket.send(JSON.stringify({type:'req',id:'foru-connect',method:'connect',params:{
      minProtocol:3,maxProtocol:4,client:{id:'gateway-client',mode:'backend',version:'1.0.0',platform:'linux'},
      role:'operator',scopes:['operator.write'],caps:[],auth:{token:this.cfg.token}
     }}));return;
    }
    if(frame.type!=='res')return;
    if(frame.id==='foru-connect'){
     if(!frame.ok){finish({status:'FAILED',error:'AUTH_FAILED',response:{code:'AUTH_FAILED'}});return;}
     authenticated=true;
     if(!frame.payload?.features?.methods?.includes('send')){finish({status:'FAILED',error:'SEND_METHOD_UNAVAILABLE',response:{code:'SEND_METHOD_UNAVAILABLE'}});return;}
     if(!input){finish();return;}
     submitted=true;
     socket.send(JSON.stringify({type:'req',id:'foru-send',method:'send',params:{to:input.to,channel:'whatsapp',accountId:'default',message:input.message,idempotencyKey:input.key}}));return;
    }
    if(frame.id!=='foru-send'||!submitted)return;
    if(frame.ok){finish(parseSubmission(frame.payload));return;}
    const text=typeof frame.error?.message==='string'?frame.error.message:'';
    if(text.includes('No active WhatsApp Web listener'))finish({status:'RETRY',error:'CHANNEL_UNAVAILABLE',response:{code:'CHANNEL_UNAVAILABLE'}});
    else if(frame.error?.code==='INVALID_REQUEST')finish({status:'FAILED',error:'INVALID_TARGET',response:{code:'INVALID_REQUEST'}});
    else finish({status:'UNKNOWN',error:'PROVIDER_OUTCOME_UNKNOWN',response:{submitted:true}});
   };
   try{socket=this.connect(this.cfg.url);socket.addEventListener('message',message);socket.addEventListener('error',failed);socket.addEventListener('close',failed);}catch{failed();}
  });
 }
}
