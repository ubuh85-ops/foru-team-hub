import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const [action]=process.argv.slice(2),file='/nginx/nginx-web-https.conf',backup='/backup/nginx-before-v2.conf',old='set $team_upstream http://foru-team-hub:4090;',next='set $team_upstream http://foru-team-hub-v2:4090;';
if(action==='backup'){const text=readFileSync(file,'utf8');if(text.split(old).length!==2)throw Error('Expected exactly one Team Hub upstream.');if(existsSync(backup))throw Error('Backup already exists.');writeFileSync(backup,text,{mode:0o600,flag:'wx'});}
else if(action==='activate'){const baseline=readFileSync(backup,'utf8'),text=readFileSync(file,'utf8');if(text!==baseline)throw Error('Nginx changed since backup; stop and inspect.');writeFileSync(file,baseline.replace(old,next));}
else if(action==='rollback'){const baseline=readFileSync(backup,'utf8'),text=readFileSync(file,'utf8');if(text!==baseline&&text!==baseline.replace(old,next))throw Error('Unexpected Nginx change; do not overwrite.');writeFileSync(file,baseline);}
else throw Error('Expected backup, activate, rollback.');console.log('Team Hub route '+action+' completed.');
