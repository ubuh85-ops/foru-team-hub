import express,{Router} from 'express';
import {rateLimit} from 'express-rate-limit';
import {createHash,randomBytes} from 'node:crypto';
import {SignJWT,jwtVerify} from 'jose';
import {z} from 'zod';
import type {PrismaClient} from '@prisma/client';
import type {Config} from './config.js';
import {authentication,hash} from './auth.js';
import {asyncRoute,ensure} from './errors.js';
import {catalog,contracts,isRead,type ToolName} from './mcp-contracts.js';
import {failure,runTool} from './mcp-tools.js';
import type {createJobs} from './push.js';
import {auditContext} from './request-context.js';

const client='foru-chatgpt',redirect='https://chatgpt.com/connector_platform_oauth_redirect',scope='foru.tasks';
const modern='2026-07-28',info={name:'foru-team-hub',version:'2.2.0'};
const versions=['2025-11-25','2025-06-18','2025-03-26'];
const safe=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function mcpServer(db:PrismaClient,cfg:Config,auth:ReturnType<typeof authentication>,jobs:ReturnType<typeof createJobs>,enabled:boolean){
 const r=Router(),base=cfg.publicUrl.replace(/\/$/,''),resource=base+'/mcp',issuer=base+'/oauth',metadata=base+'/.well-known/oauth-protected-resource',challenge='Bearer resource_metadata="'+metadata+'", scope="'+scope+'"';
 const authorize=z.object({response_type:z.literal('code'),client_id:z.literal(client),redirect_uri:z.literal(redirect),code_challenge_method:z.literal('S256'),code_challenge:z.string().regex(/^[\w-]{43}$/),resource:z.literal(resource),scope:z.literal(scope).optional(),state:z.string().min(1).max(1500)});
 const limited=rateLimit({windowMs:60000,limit:180,standardHeaders:'draft-7',legacyHeaders:false});
 r.use(['/oauth','/mcp','/.well-known'],limited,(req,_res,next)=>{const origin=req.get('origin');ensure(!origin||origin===new URL(base).origin,403,'Asal permintaan tidak diizinkan.');next();});
 r.get('/.well-known/oauth-protected-resource',(_req,res)=>res.json({resource,authorization_servers:[issuer],scopes_supported:[scope],bearer_methods_supported:['header']}));
 r.get(['/oauth/.well-known/openid-configuration','/oauth/.well-known/oauth-authorization-server'],(_req,res)=>res.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',registration_endpoint:issuer+'/register',grant_types_supported:['authorization_code'],response_types_supported:['code'],code_challenge_methods_supported:['S256'],scopes_supported:[scope],token_endpoint_auth_methods_supported:['none'],authorization_response_iss_parameter_supported:true}));
 r.post('/oauth/register',express.json({limit:'8kb'}),(req,res)=>{ensure(Array.isArray(req.body?.redirect_uris)&&req.body.redirect_uris.length===1&&req.body.redirect_uris[0]===redirect,400,'Alamat callback tidak terdaftar.');res.status(201).json({client_id:client,client_name:'ChatGPT FORU',redirect_uris:[redirect],grant_types:['authorization_code'],response_types:['code'],token_endpoint_auth_method:'none'});});
 r.get('/oauth/authorize',(req,res)=>{const q=authorize.parse(req.query),action=cfg.basePath+'/oauth/authorize?'+new URLSearchParams(q).toString();res.type('html').send('<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hubungkan FORU ke ChatGPT</title><main><h1>Hubungkan FORU Team Hub ke ChatGPT</h1><p>ChatGPT dapat membaca dan mengelola tugas, checklist, dan diskusi sesuai izin akun FORU Anda. ChatGPT juga dapat membaca laporan stok dan permintaan barang untuk outlet yang Anda akses. Owner juga dapat menjalankan pengingat tim.</p><p><a href="'+cfg.basePath+'/login" target="_blank" rel="noopener">Masuk ke FORU di tab baru</a>, lalu kembali ke halaman ini.</p><form method="post" action="'+safe(action)+'"><button>Izinkan akses untuk sesi ini</button></form></main></html>');});
 r.post('/oauth/authorize',(req,_res,next)=>{ensure(req.get('origin')===new URL(base).origin&&req.get('sec-fetch-site')!=='cross-site',403,'Asal konfirmasi tidak valid.');next();},auth.middleware,auth.requireMember,asyncRoute(async(req,res)=>{
  const q=authorize.parse(req.query);ensure(req.identity?.realActor?.workspace==='PILOT'&&req.actor?.id===req.identity.realActor.id,403,'Masuk dengan akun FORU aktif.');
  const code=randomBytes(32).toString('base64url');await db.$transaction([db.mcpGrant.deleteMany({where:{expiresAt:{lt:new Date()}}}),db.mcpGrant.create({data:{codeHash:hash(code),sessionId:req.identity.sessionId,challenge:q.code_challenge,expiresAt:new Date(Date.now()+180000)}})]);
  const url=new URL(redirect);url.search=new URLSearchParams({code,state:q.state,iss:issuer}).toString();const callback=safe(url.toString());
  res.type('html').send('<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url='+callback+'"><title>Kembali ke ChatGPT</title><main><h1>Akses FORU disetujui</h1><p><a rel="noreferrer" href="'+callback+'">Kembali ke ChatGPT</a></p></main></html>');
 }));
 r.post('/oauth/token',express.urlencoded({extended:false,limit:'8kb'}),asyncRoute(async(req,res)=>{
  const q=z.object({grant_type:z.literal('authorization_code'),client_id:z.literal(client),redirect_uri:z.literal(redirect),resource:z.literal(resource),code:z.string().max(128),code_verifier:z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/)}).safeParse(req.body);
  if(!q.success){res.status(400).json({error:'invalid_request'});return;}
  const v=q.data,row=await db.mcpGrant.findUnique({where:{codeHash:hash(v.code)}});
  if(!row||row.expiresAt<=new Date()||row.challenge!==createHash('sha256').update(v.code_verifier).digest('base64url')){res.status(400).json({error:'invalid_grant'});return;}
  const used=await db.mcpGrant.deleteMany({where:{codeHash:row.codeHash,expiresAt:{gt:new Date()}}});if(!used.count){res.status(400).json({error:'invalid_grant'});return;}
  const access_token=await new SignJWT({sid:row.sessionId,scope}).setProtectedHeader({alg:'HS256',typ:'at+jwt'}).setIssuer(issuer).setAudience(resource).setIssuedAt().setExpirationTime('1h').sign(cfg.key);
  res.json({access_token,token_type:'Bearer',expires_in:3600,scope});
 }));
 r.post('/mcp',express.json({limit:'2mb'}),asyncRoute(async(req,res)=>{
  const m=req.body,id=m?.id??null,result=(value:object)=>res.json({jsonrpc:'2.0',id,result:{...value,_meta:{'io.modelcontextprotocol/serverInfo':info}}}),error=(code:number,message:string)=>res.json({jsonrpc:'2.0',id,error:{code,message}});
  const methods=['initialize','server/discover','tools/list','tools/call','notifications/initialized','ping'];
  if(cfg.environment==='production')res.once('finish',()=>console.info('FORU MCP',methods.includes(m?.method)?m.method:'unknown',res.statusCode));
  if(m?.jsonrpc!=='2.0'||typeof m.method!=='string'||Array.isArray(m)){error(-32600,'Invalid Request');return;}
  if(m.method==='notifications/initialized'&&id===null){res.status(202).end();return;}
  if(id===null){res.status(202).end();return;}
  if(m.method==='initialize'){const v=m.params?.protocolVersion;result({protocolVersion:versions.includes(v)?v:versions[0],capabilities:{tools:{}},serverInfo:info});return;}
  if(m.method==='server/discover'){result({supportedVersions:[modern,...versions],capabilities:{tools:{}}});return;}
  if(m.method==='ping'){result({});return;}
  if(m.method==='tools/list'){result({tools:catalog});return;}
  if(m.method!=='tools/call'){error(-32601,'Method not found');return;}
  const raw=req.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];let sid:string|undefined;
  if(raw)try{const {payload}=await jwtVerify(raw,cfg.key,{issuer,audience:resource,algorithms:['HS256'],typ:'at+jwt'});if(payload.scope===scope&&typeof payload.sid==='string')sid=payload.sid;}catch{/* Expired or invalid access token. */}
  if(!sid){res.set('WWW-Authenticate',challenge).status(401).json({error:'invalid_token'});return;}
  const session=await db.session.findUnique({where:{id:sid}});if(!session||session.kind!=='POS'||session.expiresAt<=new Date()){res.set('WWW-Authenticate',challenge).status(401).json({error:'invalid_token'});return;}
  const u=await auth.mcpActor(session);
  const name=m.params?.name;
  if(typeof name!=='string'||!Object.hasOwn(contracts,name)){error(-32602,'Unknown tool');return;}
  try{
   const tool=name as ToolName;ensure(!cfg.readOnly||isRead(tool),503,'Aplikasi dalam perawatan.');
   const data=await auditContext.run({source:'MCP',requestId:req.requestId},()=>runTool(db,u,tool,m.params.arguments??{},jobs,enabled,cfg.dataDir));
   const body={success:true,data};result({content:[{type:'text',text:JSON.stringify(body)}],structuredContent:body});
   if(enabled&&!isRead(tool)&&tool!=='foru_process_notifications')void jobs.dispatch().catch(()=>console.error('FORU push dispatch failed'));
  }catch(e){const body={success:false,error:failure(e,isRead(name as ToolName))};result({isError:true,content:[{type:'text',text:JSON.stringify(body)}],structuredContent:body});}
 }));
 r.all('/mcp',(_req,res)=>res.set({'Allow':'POST','WWW-Authenticate':challenge}).status(405).end());
 return r;
}
