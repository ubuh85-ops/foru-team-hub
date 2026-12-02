import {Router} from 'express';
import type {Request,Response,RequestHandler} from 'express';
import type {PrismaClient} from '@prisma/client';
import {SignJWT,jwtVerify} from 'jose';
import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {z} from 'zod';
import type {Config} from './config.js';
import type {Actor,PosClient,PosProfile} from './types.js';
import {ApiError,asyncRoute,ensure} from './errors.js';
import {asActor} from './permissions.js';
import {seedDemo} from './seed.js';
export const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
export function seal(value:string,key:Buffer){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv),data=Buffer.concat([c.update(value,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]).toString('base64url');}
export function unseal(value:string,key:Buffer){const b=Buffer.from(value,'base64url'),c=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8');}
export function posClient(cfg:Config,fetchImpl=fetch):PosClient {
 async function request(path:string,options:RequestInit){let r:globalThis.Response;try{r=await fetchImpl(cfg.posApiUrl+path,{...options,redirect:'error',signal:AbortSignal.timeout(8000)});}catch{throw new ApiError(503,'FORU POS belum dapat dihubungi. Coba lagi sebentar.');}if(!r.ok)throw new ApiError([401,403].includes(r.status)?401:503,[401,403].includes(r.status)?'Username/password salah atau akses POS tidak aktif.':'Layanan login POS sedang tidak tersedia.');try{return await r.json();}catch{throw new ApiError(503,'Respons login POS tidak valid.');}}
 return {login:(username,password)=>request('/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username,password})}),async verify(token,id){const p=await request('/auth/me',{headers:{authorization:'Bearer '+token}}) as PosProfile;ensure(p?.id===id&&p.status==='ACTIVE'&&p.membership?.businessId===cfg.businessId&&p.membership.status==='ACTIVE',403,'Akun bukan anggota aktif bisnis FORU.');return p;}};
}
export function authentication(db:PrismaClient,cfg:Config,pos:PosClient){
 const router=Router(),cookieName='foru_team_session',audience=new URL(cfg.publicUrl).origin+cfg.basePath;
 const cookieOptions={httpOnly:true,secure:new URL(cfg.publicUrl).protocol==='https:',sameSite:'lax' as const,path:cfg.basePath+'/',maxAge:12*3600000};
 async function setSession(res:Response,posUserId:string,token:string,userId:string|null,kind='POS'){
  const s=await db.session.create({data:{posUserId,userId,kind,sealedPosToken:token?seal(token,cfg.key):'',expiresAt:new Date(Date.now()+12*3600000)}});
  const jwt=await new SignJWT({sid:s.id}).setProtectedHeader({alg:'HS256',typ:'JWT'}).setSubject(posUserId).setIssuer('foru-team-hub').setAudience(audience).setIssuedAt().setExpirationTime('12h').sign(cfg.key);res.cookie(cookieName,jwt,cookieOptions);
 }
 async function sessionFromCookie(req:Request){
  const raw=req.cookies?.[cookieName];ensure(typeof raw==='string',401,'Silakan login menggunakan akun FORU POS.','AUTH_REQUIRED');let s;
  if(/^[a-zA-Z0-9_-]{43}$/.test(raw))s=await db.session.findUnique({where:{legacyTokenHash:hash(raw)}});
  else{try{const {payload}=await jwtVerify(raw,cfg.key,{algorithms:['HS256'],issuer:'foru-team-hub',audience});ensure(typeof payload.sid==='string',401,'Sesi tidak valid.');s=await db.session.findUnique({where:{id:payload.sid}});ensure(s?.posUserId===payload.sub,401,'Sesi tidak valid.');}catch(e){if(e instanceof ApiError)throw e;throw new ApiError(401,'Sesi berakhir. Silakan login kembali.','AUTH_REQUIRED');}}
  ensure(s&&s.expiresAt>new Date(),401,'Sesi berakhir. Silakan login kembali.','AUTH_REQUIRED');
  return s;
 }
 const middleware=asyncRoute(async(req,_res,next)=>{
  const s=await sessionFromCookie(req);let profile:PosProfile;
  if(s.kind==='LOCAL_DEMO'){ensure(cfg.localDemo,401,'Sesi demo lokal tidak tersedia.');profile={id:s.posUserId,status:'ACTIVE',name:'Demo',membership:{businessId:cfg.businessId,status:'ACTIVE'}};}
  else {try{profile=await pos.verify(unseal(s.sealedPosToken,cfg.key),s.posUserId);}catch(e){if(e instanceof ApiError&&e.status===503)throw e;throw new ApiError(401,'Akses POS atau sesi sudah tidak aktif. Silakan masuk kembali.','AUTH_REQUIRED');}}
  const linked=await db.user.findFirst({where:s.kind==='LOCAL_DEMO'?{id:s.userId!}:{posUserId:s.posUserId}});let actor=linked?await asActor(db,linked.id):null;const realActor=actor;
  if(actor)ensure(actor.state==='ACTIVE',403,'Akses Team Hub dinonaktifkan. Hubungi Owner.');
  if(req.headers['x-foru-mode']==='demo'&&actor?.workspace==='PILOT'){ensure(actor.role==='OWNER',403,'Ruang demo hanya dapat dibuka Owner.');const id=typeof req.headers['x-demo-user']==='string'?req.headers['x-demo-user']:'demo-owner';actor=await asActor(db,id);ensure(actor?.workspace==='DEMO'&&actor.state==='ACTIVE',403,'Persona demo tidak tersedia.');}
  req.identity={sessionId:s.id,posUserId:s.posUserId,profile,actor,realActor};if(actor)req.actor=actor;next();
 });
 router.post('/login',asyncRoute(async(req,res)=>{
  const b=z.object({username:z.string().trim().min(1,'Isi username POS.').max(100),password:z.string().min(1,'Isi password POS.').max(1024)}).parse(req.body),key='user:'+hash(b.username.toLowerCase()),now=new Date();
  const old=await db.loginAttempt.findUnique({where:{key}});ensure(!old||old.expiresAt<now||old.count<8,429,'Terlalu banyak percobaan. Tunggu 10 menit.');
  await db.loginAttempt.upsert({where:{key},create:{key,count:1,expiresAt:new Date(Date.now()+600000)},update:old&&old.expiresAt>now?{count:{increment:1}}:{count:1,expiresAt:new Date(Date.now()+600000)}});
  const d=await pos.login(b.username,b.password);ensure(typeof d.token==='string'&&d.user?.id,503,'Respons login POS tidak valid.');await pos.verify(d.token,d.user.id);const user=await db.user.findUnique({where:{posUserId:d.user.id}});if(user)ensure(user.state==='ACTIVE',403,'Akses Team Hub dinonaktifkan. Hubungi Owner.');await setSession(res,d.user.id,d.token,user?.id||null);await db.loginAttempt.deleteMany({where:{key}});res.json({ok:true});
 }));
 router.post('/logout',asyncRoute(async(req,res)=>{try{const s=await sessionFromCookie(req);await db.session.deleteMany({where:{id:s.id}});}catch(e){if(!(e instanceof ApiError)||e.status!==401)throw e;}res.clearCookie(cookieName,{...cookieOptions,maxAge:undefined});res.json({ok:true});}));
 router.get('/me',middleware,asyncRoute(async(req,res)=>{res.json({user:req.actor||null,requiresActivation:!req.actor,posName:req.identity!.profile.name||req.identity!.profile.username||'Akun POS',canDemo:req.identity!.realActor?.role==='OWNER'&&req.identity!.realActor.workspace==='PILOT'});}));
 router.post('/activate',middleware,asyncRoute(async(req,res)=>{
  ensure(!req.actor,409,'Akun ini sudah terhubung.');const {code}=z.object({code:z.string().trim().min(12).max(100)}).parse(req.body),codeHash=hash(code.replace(/\s+/g,'')),now=new Date();
  const entry=await db.accessCode.findUnique({where:{codeHash},include:{user:true}});ensure(entry&&!entry.usedAt&&entry.expiresAt>now&&entry.user.state==='INVITED'&&!entry.user.posUserId,400,'Kode salah, kedaluwarsa, atau sudah digunakan.');
  await db.$transaction(async tx=>{const r=await tx.accessCode.updateMany({where:{userId:entry.userId,usedAt:null,expiresAt:{gt:now}},data:{usedAt:now,usedByPosUserId:req.identity!.posUserId}});ensure(r.count===1,409,'Kode telah digunakan.');await tx.user.update({where:{id:entry.userId},data:{posUserId:req.identity!.posUserId,state:'ACTIVE',version:{increment:1}}});await tx.session.update({where:{id:req.identity!.sessionId},data:{userId:entry.userId}});await tx.adminLog.create({data:{workspace:'PILOT',actorId:entry.userId,action:'MEMBER_ACTIVATED',targetId:entry.userId,message:'Anggota menautkan akun FORU POS melalui kode sekali pakai.'}});});res.json({ok:true});
 }));
 router.post('/demo',middleware,asyncRoute(async(req,res)=>{ensure(req.identity?.realActor?.role==='OWNER'&&req.identity.realActor.workspace==='PILOT',403,'Ruang demo hanya untuk Owner.');await seedDemo(db);res.json({ok:true});}));
 const requireMember:RequestHandler=(req,_res,next)=>{try{ensure(req.actor,403,'Aktivasi anggota diperlukan. Minta kode pribadi kepada Owner.','ACTIVATION_REQUIRED');next();}catch(e){next(e);}};
 async function canPush(userId:string){const u=await db.user.findUnique({where:{id:userId}});if(!u?.posUserId||u.workspace!=='PILOT'||u.state!=='ACTIVE')return false;const s=await db.session.findFirst({where:{posUserId:u.posUserId,expiresAt:{gt:new Date()},kind:'POS'},orderBy:{expiresAt:'desc'}});if(!s)return false;try{await pos.verify(unseal(s.sealedPosToken,cfg.key),s.posUserId);return true;}catch(e){if(e instanceof ApiError&&e.status===503)throw e;return false;}}
 async function mcpActor(s:{sealedPosToken:string;posUserId:string;userId:string|null}){
  await pos.verify(unseal(s.sealedPosToken,cfg.key),s.posUserId);
  const linked=await db.user.findUnique({where:{posUserId:s.posUserId},select:{id:true}});
  ensure(linked&&linked.id===s.userId,403,'Akun FORU belum aktif.');
  const u=await asActor(db,linked.id);ensure(u?.workspace==='PILOT'&&u.state==='ACTIVE',403,'Akses FORU tidak aktif.');return u;
 }
 return {router,middleware,requireMember,canPush,setSession,mcpActor};
}
export function actor(req:Request):Actor {ensure(req.actor,403,'Aktivasi anggota diperlukan.');return req.actor;}
