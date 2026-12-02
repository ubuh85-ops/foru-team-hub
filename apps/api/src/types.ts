import type {Workspace,UserRole,MemberState,Prisma} from '@prisma/client';
export interface Actor {id:string;name:string;username:string;role:UserRole;workspace:Workspace;state:MemberState;outletIds:string[];}
export interface PosProfile {id:string;username?:string;name?:string;status:string;membership:{businessId:string;status:string};}
export interface PosClient {login(username:string,password:string):Promise<{token:string;user:{id:string}}>;verify(token:string,id:string):Promise<PosProfile>;}
export interface Identity {sessionId:string;posUserId:string;profile:PosProfile;actor:Actor|null;realActor:Actor|null;}
declare module 'express-serve-static-core' {interface Request {identity?:Identity;actor?:Actor;requestId:string;}}
export type Db=Prisma.TransactionClient;
export const userSelect={id:true,name:true,username:true,role:true,state:true,workspace:true,version:true,createdAt:true,outlets:{include:{outlet:true}}} as const;
