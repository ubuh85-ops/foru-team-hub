import type {PrismaClient} from '@prisma/client';
import type {Actor,Db} from './types.js';
import type {ActivityRow} from './activities.js';
import {canManage,canViewActivity,canDelete,eligiblePic} from './permissions.js';
import {ensure} from './errors.js';

export function activityDto(a:ActivityRow,u:Actor){
 const task=a.type==='TASK',manager=canManage(u,a),worker=a.picId===u.id||a.members.some(m=>m.userId===u.id),elevated=u.role!=='STAFF'&&manager,canWork=task&&a.status!=='DONE'&&!a.archivedAt&&(elevated||worker),done=a.steps.filter(s=>s.done).length;
 return {...a,canView:canViewActivity(u,a),canManage:manager,canDelete:canDelete(u,a),canEdit:manager&&a.status!=='DONE'&&!a.archivedAt,canWork,canClose:task&&a.picId===u.id&&a.status!=='DONE'&&!a.archivedAt&&a.steps.every(s=>s.done),progress:{done,total:a.steps.length,percent:a.steps.length?Math.round(done/a.steps.length*100):0},steps:a.steps.map(s=>({...s,canCheck:canWork&&(elevated||a.picId===u.id||s.picId===u.id||s.assignees.some(p=>p.userId===u.id)||s.picId===null&&!s.assignees.length)}))};
}
export async function validateTeam(db:PrismaClient|Db,u:Actor,outletId:string|null,picId:string|null,memberIds:string[]){
 if(outletId){ensure(u.outletIds.includes(outletId),403,'Outlet di luar akses Anda.');ensure(await db.outlet.count({where:{id:outletId,workspace:u.workspace,active:true}}),400,'Pilih outlet aktif.');}
 const ids=[...new Set(memberIds)].filter(id=>id!==picId);for(const id of [picId,...ids].filter((v):v is string=>v!==null))await eligiblePic(db,u.workspace,outletId,id);return ids;
}
export async function mentionCandidates(db:PrismaClient|Db,u:Actor,a:ActivityRow){
 const users=await db.user.findMany({where:{workspace:u.workspace,state:'ACTIVE',...(a.outletId?{OR:[{role:'OWNER' as const},{outlets:{some:{outletId:a.outletId}}}]}:{OR:[{role:'OWNER' as const},{id:{in:[a.createdById,a.picId,...a.members.map(m=>m.userId)].filter((v):v is string=>v!==null)}}]})},include:{outlets:true},orderBy:{name:'asc'}});
 return users.filter(p=>canViewActivity({...p,outletIds:p.role==='OWNER'&&a.outletId?[a.outletId]:p.outlets.map(o=>o.outletId)},a)).map(p=>({id:p.id,name:p.name,username:p.username,role:p.role}));
}
