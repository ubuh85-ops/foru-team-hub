import {z} from 'zod';
export interface WhatsAppConfig {
 enabled:boolean;provider:'openclaw';transport:'cli'|'gateway'|'bridge';
 gatewayUrl:string;gatewayToken:string;cliPath:string;maxRetries:number;
 retrySeconds:number[];baseUrl:string;timeoutMs:number;
 dailyGroup?:{id:string;name:string};
}
export function internalUrl(value:string){
 const u=new URL(value),host=u.hostname.replace(/^\[|\]$/g,'');
 const privateHost=['localhost','::1'].includes(host)||/^127\./.test(host)||/^10\./.test(host)||/^192\.168\./.test(host)||/^172\.(1[6-9]|2\d|3[01])\./.test(host)||/^[a-z][a-z0-9-]*$/i.test(host)||host.endsWith('.internal');
 if(!['http:','https:'].includes(u.protocol)||!privateHost||u.username||u.password||u.search||u.hash)throw Error('OpenClaw URL must use a private HTTP endpoint');
 return u.toString().replace(/\/$/,'');
}
export function loadWhatsAppConfig(publicUrl:string,env:NodeJS.ProcessEnv=process.env):WhatsAppConfig {
 const input=z.object({
  WHATSAPP_NOTIFICATION_ENABLED:z.enum(['true','false']).default('false'),
  WHATSAPP_PROVIDER:z.literal('openclaw').default('openclaw'),
  OPENCLAW_TRANSPORT:z.enum(['cli','gateway','bridge']).optional(),
  OPENCLAW_CLI_PATH:z.string().min(1).default('openclaw'),
  WHATSAPP_MAX_RETRIES:z.coerce.number().int().min(0).max(10).default(3),
  WHATSAPP_TIMEOUT_MS:z.coerce.number().int().min(1000).max(120000).default(90000)
 }).parse(env);
 const base=new URL(env.FORU_HUB_BASE_URL||publicUrl);
 if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash)throw Error('Invalid FORU_HUB_BASE_URL');
 const intervals=(env.WHATSAPP_RETRY_INTERVALS_SECONDS||'60,300,900').split(',').map(Number);
 if(!intervals.length||intervals.some(n=>!Number.isInteger(n)||n<1||n>86400))throw Error('Invalid WhatsApp retry intervals');
 const transport=input.OPENCLAW_TRANSPORT||(env.OPENCLAW_GATEWAY_URL?'gateway':'cli');
 const gatewayUrl=env.OPENCLAW_GATEWAY_URL?internalUrl(env.OPENCLAW_GATEWAY_URL):'';
 const gatewayToken=env.OPENCLAW_GATEWAY_TOKEN||'';
 const groupId=env.WHATSAPP_DAILY_GROUP_ID?.trim(),groupName=env.WHATSAPP_DAILY_GROUP_NAME?.trim();
 if(groupId&&!/^[0-9]+(?:-[0-9]+)?@g\.us$/.test(groupId)||groupId&&!groupName||groupName&&!groupId)throw Error('Daily summary requires a verified WhatsApp group ID and name');
 if(input.WHATSAPP_NOTIFICATION_ENABLED==='true'&&transport!=='cli'&&(!gatewayUrl||!gatewayToken))throw Error('OpenClaw URL and token required');
 return {enabled:input.WHATSAPP_NOTIFICATION_ENABLED==='true',provider:input.WHATSAPP_PROVIDER,transport,gatewayUrl,gatewayToken,cliPath:input.OPENCLAW_CLI_PATH,maxRetries:input.WHATSAPP_MAX_RETRIES,retrySeconds:intervals,timeoutMs:input.WHATSAPP_TIMEOUT_MS,baseUrl:base.toString().replace(/\/?$/,'/'),...(groupId&&groupName?{dailyGroup:{id:groupId,name:groupName}}:{})};
}
