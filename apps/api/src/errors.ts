import type {Request,Response,NextFunction,RequestHandler} from 'express';
import {Prisma} from '@prisma/client';
import {ZodError} from 'zod';
export class ApiError extends Error {constructor(public status:number,message:string,public code='REQUEST_ERROR',public details?:unknown){super(message);}}
export function ensure(value:unknown,status:number,message:string,code?:string):asserts value {if(!value)throw new ApiError(status,message,code);}
export const asyncRoute=(fn:(req:Request,res:Response,next:NextFunction)=>Promise<unknown>):RequestHandler=>(req,res,next)=>{Promise.resolve(fn(req,res,next)).catch(next);};
export function errorHandler(e:unknown,req:Request,res:Response,_next:NextFunction){
 if(e instanceof ApiError){res.status(e.status).json({error:{code:e.code,message:e.message,details:e.details,requestId:req.requestId}});return;}
 if(e instanceof ZodError){res.status(400).json({error:{code:'VALIDATION_ERROR',message:e.issues[0]?.message||'Data tidak valid.',fields:e.flatten().fieldErrors,requestId:req.requestId}});return;}
 if(e instanceof Prisma.PrismaClientKnownRequestError){if(['P2002','P2003','P2025'].includes(e.code)){res.status(e.code==='P2025'?404:409).json({error:{code:e.code,message:e.code==='P2002'?'Data tersebut sudah digunakan.':e.code==='P2003'?'Data masih digunakan atau referensi tidak valid.':'Data tidak ditemukan.',requestId:req.requestId}});return;}}
 if(e instanceof Error&&'code'in e&&e.code==='LIMIT_FILE_SIZE'){res.status(413).json({error:{code:'FILE_TOO_LARGE',message:'Foto maksimal 2 MB.'}});return;}
 if(e instanceof Error&&'code'in e&&String(e.code).startsWith('LIMIT_')){res.status(400).json({error:{code:'UPLOAD_INVALID',message:'Unggah satu foto pada kolom file.'}});return;}
 if(e instanceof Error&&'type'in e&&['entity.too.large','entity.parse.failed'].includes(String(e.type))){res.status(e.type==='entity.too.large'?413:400).json({error:{code:'BODY_INVALID',message:'Isi permintaan tidak valid atau terlalu besar.'}});return;}
 console.error('FORU request failed',{id:req.requestId,kind:e instanceof Error?e.name:'Unknown'});res.status(500).json({error:{code:'INTERNAL_ERROR',message:'Permintaan belum dapat diproses. Coba lagi.',requestId:req.requestId}});
}
