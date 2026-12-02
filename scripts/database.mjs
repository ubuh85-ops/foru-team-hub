import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const [action]=process.argv.slice(2);if(!['migrate','migrate-rehearsal','import','import-rehearsal'].includes(action))throw Error('Choose migrate, migrate-rehearsal, import, import-rehearsal.');
const url=new URL(process.env.DATABASE_URL||'');if(url.pathname!=='/foru_team')throw Error('Expected dedicated foru_team database.');if(action.endsWith('-rehearsal'))url.pathname='/foru_team_rehearsal';process.env.DATABASE_URL=url.href;
const child=action.startsWith('migrate')?spawnSync(process.execPath,[resolve('node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:resolve('apps/api'),env:process.env,stdio:'inherit'}):spawnSync(process.execPath,[resolve('scripts/import-v1.mjs'),'/legacy','/data'],{env:process.env,stdio:'inherit'});process.exit(child.status??1);
