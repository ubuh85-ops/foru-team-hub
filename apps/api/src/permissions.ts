import type {Prisma,PrismaClient,Workspace} from '@prisma/client';
import type {Actor,Db} from './types.js';
import {ensure} from './errors.js';
type AccessItem={workspace:string;outletId:string|null;type?:string;picId?:string|null;createdById?:string;members?:{userId:string}[]};
export const taskParticipant=(u:Actor,a:AccessItem)=>a.picId===u.id||a.createdById===u.id||!!a.members?.some(m=>m.userId===u.id);
export const canViewActivity=(u:Actor,a:AccessItem)=>a.workspace===u.workspace&&(u.role==='OWNER'||(a.outletId!==null?u.outletIds.includes(a.outletId):a.type==='TASK'&&taskParticipant(u,a)));
export const canManage=(u:Actor,a:AccessItem)=>canViewActivity(u,a)&&(u.role!=='STAFF'||a.picId===u.id||a.type==='TASK'&&a.createdById===u.id);
export const canDelete=(u:Actor,a:AccessItem)=>canViewActivity(u,a)&&(u.role!=='STAFF'||a.createdById===u.id);
export const scoped=(u:Actor)=>({workspace:u.workspace,outletId:{in:u.outletIds}});
export function activityScope(u:Actor):Prisma.ActivityWhereInput{return {workspace:u.workspace,...(u.role==='OWNER'?{}:{OR:[{outletId:{in:u.outletIds}},{type:'TASK',outletId:null,OR:[{picId:u.id},{createdById:u.id},{members:{some:{userId:u.id}}}]}]})};}
export function owner(u:Actor){ensure(u.role==='OWNER',403,'Hanya Owner dapat melakukan tindakan ini.');}
export async function asActor(db:PrismaClient,id:string):Promise<Actor|null>{const u=await db.user.findUnique({where:{id},include:{outlets:true}});if(!u)return null;const outletIds=u.role==='OWNER'?(await db.outlet.findMany({where:{workspace:u.workspace},select:{id:true}})).map(o=>o.id):u.outlets.map(o=>o.outletId);return {id:u.id,name:u.name,username:u.username,role:u.role,workspace:u.workspace,state:u.state,outletIds};}
export async function eligiblePic(db:PrismaClient|Db,workspace:Workspace,outletId:string|null,picId:string){const p=await db.user.findUnique({where:{id:picId},include:{outlets:true}});ensure(p&&p.workspace===workspace&&p.state==='ACTIVE'&&(outletId===null||p.role==='OWNER'||p.outlets.some(o=>o.outletId===outletId)),400,'Pilih anggota aktif yang memiliki akses ke tugas atau outlet ini.');return p;}
