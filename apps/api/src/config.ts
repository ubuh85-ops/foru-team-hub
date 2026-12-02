import {loadWhatsAppConfig,type WhatsAppConfig} from './whatsapp/config.js';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {randomBytes} from 'node:crypto';
export interface Config {environment:string;port:number;basePath:string;publicUrl:string;posApiUrl:string;businessId:string;dataDir:string;key:Buffer;vapidPublic:string;vapidPrivate:string;localDemo:boolean;readOnly:boolean;whatsapp?:WhatsAppConfig;}
export async function loadConfig():Promise<Config>{
 const environment=process.env.NODE_ENV||'development',publicUrl=process.env.PUBLIC_URL||'http://127.0.0.1:5173/team/',url=new URL(publicUrl),basePath=(process.env.BASE_PATH||url.pathname).replace(/\/$/,'');
 if(!/^\/[a-z0-9-]+$/.test(basePath)||url.pathname!==basePath+'/')throw Error('PUBLIC_URL and BASE_PATH must use the same dedicated path');
 if(environment==='production'&&url.protocol!=='https:')throw Error('HTTPS required');
 const dataDir=resolve(process.env.DATA_DIR||'../../data');mkdirSync(dataDir,{recursive:true,mode:0o700});mkdirSync(join(dataDir,'attachments'),{recursive:true,mode:0o700});
 const keyFile=join(dataDir,'private.json');let secrets:{sessionKey:string;vapidPublic:string;vapidPrivate:string};
 if(existsSync(keyFile))secrets=JSON.parse(readFileSync(keyFile,'utf8'));else{const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),j=await crypto.subtle.exportKey('jwk',pair.privateKey);secrets={sessionKey:randomBytes(32).toString('base64url'),vapidPublic:Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url'),vapidPrivate:j.d!};writeFileSync(keyFile,JSON.stringify(secrets),{flag:'wx',mode:0o600});}
 const localDemo=process.env.ENABLE_LOCAL_DEMO==='true';if(localDemo&&(environment!=='development'||!['127.0.0.1','localhost'].includes(url.hostname)))throw Error('Local demo login cannot run in production or on a public host');
 return {whatsapp:loadWhatsAppConfig(publicUrl),environment,port:Number(process.env.PORT||4091),basePath,publicUrl,posApiUrl:process.env.POS_API_URL||'http://api:3000/api',businessId:process.env.POS_BUSINESS_ID||'business_foru',dataDir,key:Buffer.from(secrets.sessionKey,'base64url'),vapidPublic:secrets.vapidPublic,vapidPrivate:secrets.vapidPrivate,localDemo,readOnly:process.env.READ_ONLY==='true'};
}
