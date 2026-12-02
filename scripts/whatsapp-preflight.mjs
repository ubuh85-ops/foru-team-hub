// Read-only check. Never invokes message/send.
import {loadWhatsAppConfig} from '../apps/api/dist/whatsapp/config.js';
import {OpenClawWhatsAppProvider} from '../apps/api/dist/whatsapp/provider.js';
const cfg=loadWhatsAppConfig(process.env.FORU_HUB_BASE_URL||process.env.PUBLIC_URL||'http://127.0.0.1/team/');
const result=await new OpenClawWhatsAppProvider(cfg).health();
console.log(JSON.stringify({enabled:cfg.enabled,transport:cfg.transport,...result}));
process.exitCode=result.reachable?0:1;
