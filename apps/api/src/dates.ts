import {ensure} from './errors.js';
export const wibDate=(now=new Date())=>new Date(now.getTime()+7*3600000).toISOString().slice(0,10);
export function periodRange(period:string,from?:string,to?:string,now=new Date()):{gte:Date;lt:Date}|undefined{
 if(period==='all')return;const local=new Date(now.getTime()+7*3600000),today=wibDate(now);let start=today,end=new Date(Date.parse(today+'T00:00:00+07:00')+86400000);
 if(period==='week'){const day=(local.getUTCDay()+6)%7;start=wibDate(new Date(now.getTime()-day*86400000));end=new Date(Date.parse(start+'T00:00:00+07:00')+7*86400000);}
 if(period==='month'){start=today.slice(0,8)+'01';end=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,1)-7*3600000);}
 if(period==='custom'){ensure(from&&to,400,'Pilih tanggal awal dan akhir.');for(const d of [from,to]){const parsed=new Date(d+'T00:00:00+07:00');ensure(Number.isFinite(parsed.getTime())&&wibDate(parsed)===d,400,'Tanggal tidak valid.');}start=from;end=new Date(Date.parse(to+'T00:00:00+07:00')+86400000);}
 const gte=new Date(start+'T00:00:00+07:00');ensure(Number.isFinite(gte.getTime())&&Number.isFinite(end.getTime())&&gte<end&&end.getTime()-gte.getTime()<=732*86400000,400,'Rentang tanggal tidak valid atau lebih dari dua tahun.');return {gte,lt:end};
}
