import {startStockCheckServer} from './team-hub-ops-stock.mjs';
import {totals} from './stock-requests.js';
import {cleanPurgeFiles} from './trash.js';
import {createDb} from './db.js';
import {resolve} from 'node:path';
import {loadConfig} from './config.js';
import {createApp} from './app.js';
try{process.loadEnvFile(resolve('../../.env'));}catch{/* Runtime environment is the default configuration source. */}
const cfg=await loadConfig(),db=createDb(),jobsEnabled=cfg.environment==='production'&&process.env.RUN_JOBS!=='false';await db.$connect();
const {app,jobs,whatsapp}=createApp(db,cfg,{jobsEnabled}),pending=new Set<Promise<unknown>>();const tick=()=>{const p=Promise.all([jobs.run('vps-v2'),cleanPurgeFiles(db,cfg.dataDir)]);pending.add(p);p.catch(()=>console.error('FORU background job failed')).finally(()=>pending.delete(p));};
const server=app.listen(cfg.port,cfg.environment==='production'?'0.0.0.0':'127.0.0.1',()=>{console.log('FORU Team Hub v2 ready');if(jobsEnabled)setTimeout(tick,5000).unref();});
const opsStock=cfg.environment==='production'?startStockCheckServer(db,totals):null;
const whatsappTick=()=>{const p=whatsapp.dispatch();pending.add(p);p.catch(()=>console.error('FORU WhatsApp worker failed')).finally(()=>pending.delete(p));};
const whatsappTimer=jobsEnabled&&!cfg.readOnly?setInterval(whatsappTick,5000):null;whatsappTimer?.unref();
const timer=jobsEnabled?setInterval(tick,300000):null;timer?.unref();
async function stop(){whatsapp.stop();if(whatsappTimer)clearInterval(whatsappTimer);opsStock?.close();if(timer)clearInterval(timer);const closing=new Promise<void>(r=>server.close(()=>r()));await Promise.race([Promise.allSettled([closing,...pending]),new Promise(r=>setTimeout(r,Math.max(25000,(cfg.whatsapp?.timeoutMs||20000)+10000)))]);await db.$disconnect();process.exit(0);}process.on('SIGTERM',stop);process.on('SIGINT',stop);
