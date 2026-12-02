const paths=new Set(['/','/my-todo','/tasks','/activities','/stock','/purchases','/checklists','/outlets','/team','/reports']);
// Keep the detail link through POS sign-in; never redirect outside Team Hub.
export function loginTarget(value:string|null){
 if(!value||!value.startsWith('/')||value.startsWith('//')||/[\\\u0000-\u0020]/.test(value))return '/';
 try{const url=new URL(value,'https://foru.invalid');return url.origin==='https://foru.invalid'&&paths.has(url.pathname)?url.pathname+url.search+url.hash:'/';}catch{return '/';}
}
