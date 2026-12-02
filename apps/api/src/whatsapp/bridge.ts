import {OpenClawGatewayWhatsAppProvider} from './gateway-ws.js';
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {mkdir,readFile,open,rename,rmdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {z} from 'zod';
import {OpenClawWhatsAppProvider,type WhatsAppProvider,type Submission} from './provider.js';
import {loadWhatsAppConfig} from './config.js';

const bodySchema=z.strictObject({to:z.string().regex(/^(?:\+[1-9][0-9]{7,14}|[0-9]+(?:-[0-9]+)?@g\.us)$/),message:z.string().min(1).max(8000),key:z.string().regex(/^[a-zA-Z0-9:_.-]{1,220}$/)});
function respond(res:ServerResponse,status:number,data:unknown){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req:IncomingMessage){
 const chunks:Buffer[]=[];let size=0;
 for await(const chunk of req){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>16384)throw Error('Too large');chunks.push(bytes);}
 return bodySchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
export function createWhatsAppBridge(provider:WhatsAppProvider,token:string,stateDir:string,allowedGroups:string[]=[]){
 if(token.length<32)throw Error('Bridge token must contain at least 32 characters');
 const digest=(s:string)=>createHash('sha256').update(s).digest();
 const expected=digest('Bearer '+token);
 const server=createServer({requestTimeout:120000,headersTimeout:10000},async(req,res)=>{
  if(!timingSafeEqual(digest(req.headers.authorization||''),expected)){respond(res,401,{error:'Unauthorized'});return;}
  if(req.url==='/health'&&req.method==='GET'){respond(res,200,await provider.health());return;}
  if(req.url!=='/v1/messages'||req.method!=='POST'){respond(res,404,{error:'Not found'});return;}
  let input:z.infer<typeof bodySchema>;
  try{input=await body(req);}catch{respond(res,400,{error:'Invalid request'});return;}
  if(input.to.endsWith('@g.us')&&!allowedGroups.includes(input.to)){respond(res,403,{code:'GROUP_NOT_ALLOWED'});return;}
  const key=digest(input.key).toString('hex'),file=join(stateDir,key+'.json'),lock=join(stateDir,key+'.lock');
  const payloadHash=digest(JSON.stringify([input.to,input.message])).toString('hex');
  try{await mkdir(stateDir,{recursive:true,mode:0o700});await mkdir(lock,{mode:0o700});}
  catch{respond(res,200,{code:'BRIDGE_OUTCOME_UNKNOWN'});return;}
  async function persist(result:Submission){
   const temp=file+'.'+randomUUID();
   const handle=await open(temp,'wx',0o600);
   try{await handle.writeFile(JSON.stringify({payloadHash,result}));await handle.sync();}finally{await handle.close();}
   await rename(temp,file);
  }
  try{
   let old:{payloadHash:string;result:Submission}|null=null;
   try{old=JSON.parse(await readFile(file,'utf8'));}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
   if(old&&old.payloadHash!==payloadHash){respond(res,409,{code:'KEY_CONFLICT'});return;}
   if(old&&['SENT','UNKNOWN'].includes(old.result.status)){
    respond(res,200,old.result.status==='SENT'?{messageId:old.result.messageId}:{code:'BRIDGE_OUTCOME_UNKNOWN'});return;
   }
   await persist({status:'UNKNOWN',error:'IN_FLIGHT',response:{}});
   const result=await provider.send(input);
   await persist(result);
   const code=result.status==='RETRY'?'CHANNEL_UNAVAILABLE':result.status==='FAILED'?'POLICY_DENIED':'BRIDGE_OUTCOME_UNKNOWN';
   respond(res,200,result.status==='SENT'?{messageId:result.messageId}:{code,providerError:result.error});
  }catch{respond(res,200,{code:'BRIDGE_OUTCOME_UNKNOWN'});}
  finally{await rmdir(lock).catch(()=>{});}
 });
 return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const tokenFile=process.env.OPENCLAW_BRIDGE_TOKEN_FILE;
 if(!tokenFile||!process.env.OPENCLAW_BRIDGE_STATE_DIR)throw Error('Bridge token file and state directory required');
 const token=(await readFile(tokenFile,'utf8')).trim(),run=promisify(execFile);
 const cfg=loadWhatsAppConfig('http://127.0.0.1/team/',{OPENCLAW_TRANSPORT:'cli',WHATSAPP_NOTIFICATION_ENABLED:'true',WHATSAPP_TIMEOUT_MS:process.env.WHATSAPP_TIMEOUT_MS||'90000'});
 const entry=process.env.OPENCLAW_ENTRYPOINT||'/app/dist/index.js';
 const provider=process.env.OPENCLAW_BRIDGE_UPSTREAM_TRANSPORT==='cli'
  ?new OpenClawWhatsAppProvider(cfg,fetch,(_file,args,options)=>run(process.execPath,[entry,...args],options))
  :new OpenClawGatewayWhatsAppProvider({url:process.env.OPENCLAW_BRIDGE_UPSTREAM_URL||'ws://127.0.0.1:18789',token:process.env.OPENCLAW_GATEWAY_TOKEN||'',timeoutMs:Math.max(1000,cfg.timeoutMs-5000)});
 const groups=(process.env.OPENCLAW_BRIDGE_ALLOWED_GROUPS||'').split(',').map(s=>s.trim()).filter(Boolean);
 if(groups.some(id=>!/^\d+(?:-\d+)?@g\.us$/.test(id)))throw Error('Invalid group allowlist');
 const server=createWhatsAppBridge(provider,token,process.env.OPENCLAW_BRIDGE_STATE_DIR,groups);
 server.listen(Number(process.env.OPENCLAW_BRIDGE_PORT||18790),'0.0.0.0');
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close());
}
