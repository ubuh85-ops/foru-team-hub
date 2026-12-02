export const base=import.meta.env.BASE_URL;
export class ApiError extends Error {constructor(message:string,public status:number,public code:string,public details?:unknown){super(message);}}
export async function api<T>(path:string,options:Omit<RequestInit,'body'>&{body?:unknown}={}):Promise<T>{
 const {body,...rest}=options,headers=new Headers(options.headers);headers.set('x-foru-mode',sessionStorage.getItem('foru-v2-mode')||'pilot');if(sessionStorage.getItem('foru-v2-persona'))headers.set('x-demo-user',sessionStorage.getItem('foru-v2-persona')!);if(body!==undefined&&!(body instanceof FormData))headers.set('content-type','application/json');
 const r=await fetch(base+'api/'+path,{...rest,headers,credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw new ApiError(d.error?.message||'Koneksi bermasalah. Coba lagi.',r.status,d.error?.code||'NETWORK_ERROR',d.error?.details);return d;
}
export const params=(o:object)=>new URLSearchParams(Object.entries(o).filter(([,v])=>v!==undefined&&v!==''&&v!==null).map(([k,v])=>[k,String(v)])).toString();
export const dateTime=(s:string|null)=>!s?'Tanpa deadline':new Date(s).toLocaleString('id-ID',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jakarta'});
export const money=(n:string|number|null|undefined)=>n==null?'—':new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Number(n));
export const num=(n:string|number)=>new Intl.NumberFormat('id-ID',{maximumFractionDigits:3}).format(Number(n));
export const initials=(s:string)=>s.trim().split(/\s+/).slice(0,2).map(v=>v[0]).join('').toUpperCase();
export const localInput=(s:string)=>new Date(new Date(s).getTime()+7*3600000).toISOString().slice(0,16);
export const inputISO=(s:string)=>new Date(s+'+07:00').toISOString();
