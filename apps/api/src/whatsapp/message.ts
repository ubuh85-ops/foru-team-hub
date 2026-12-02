import {parsePhoneNumberFromString} from 'libphonenumber-js/max';
import {z} from 'zod';

export function normalizeWhatsAppNumber(value:string):string {
 const input=value.trim();
 if(!/^[+0-9() .-]+$/.test(input))throw Error('Nomor WhatsApp tidak valid.');
 const digits=input.replace(/[() .-]/g,'');
 const raw=digits.startsWith('62')?'+'+digits:digits.startsWith('8')?'0'+digits:digits;
 const phone=parsePhoneNumberFromString(raw,'ID');
 if(!phone||!phone.isValid()||phone.ext)throw Error('Nomor WhatsApp tidak valid.');
 return phone.number;
}
export const phoneInput=z.string().trim().max(40).transform((s,ctx)=>{
 if(!s)return null;
 try{return normalizeWhatsAppNumber(s);}catch{ctx.addIssue({code:'custom',message:'Gunakan nomor WhatsApp yang valid, misalnya diawali 08 atau +62.'});return z.NEVER;}
});
export const snapshotSchema=z.object({title:z.string(),description:z.string(),outlet:z.string().nullable(),priority:z.string(),dueAt:z.string().nullable(),picName:z.string()});
export type TaskSnapshot=z.infer<typeof snapshotSchema>;
export function taskMessage(s:TaskSnapshot,taskId:string,baseUrl:string){
 const deadline=s.dueAt?new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'long',timeStyle:'short'}).format(new Date(s.dueAt))+' WIB':null;
 const priority:Record<string,string>={LOW:'Rendah',NORMAL:'Normal',HIGH:'Tinggi',URGENT:'Urgent'};
 const link=new URL('my-todo',baseUrl);link.searchParams.set('task',taskId);
 return ['📋 TUGAS BARU – FORU','Halo '+s.picName+', ada tugas baru untuk kamu.','Tugas: '+s.title,
  ...(s.outlet?['Outlet: '+s.outlet]:[]),...(s.priority?['Prioritas: '+(priority[s.priority]||s.priority)]:[]),
  ...(deadline?['Deadline: '+deadline]:[]),...(s.description.trim()?['Instruksi:\n'+s.description]:[]),
  'Silakan cek dan update status tugas melalui FORU Team Hub.',link.toString(),'Pesan otomatis FORU Team Hub.'].join('\n\n');
}

export const actionSnapshotSchema=z.object({title:z.string(),picName:z.string(),description:z.string().default(''),outlet:z.string().nullable().optional(),priority:z.string().optional(),dueAt:z.string().nullable().optional(),kind:z.string().optional(),step:z.string().optional(),deliveryId:z.string().optional(),actorName:z.string().nullable().optional(),number:z.string().optional(),quantity:z.number().optional(),unit:z.string().optional(),remaining:z.number().nullable().optional()});
export function actionMessage(event:string,s:z.infer<typeof actionSnapshotSchema>,source:{taskId:string|null;stockRequestId:string|null},baseUrl:string){
 const stock=event.startsWith('STOCK_REQUEST_');
 const headings:Record<string,string>={ACTIVITY_ASSIGNED:'📋 PENUGASAN BARU',CHECKLIST_ASSIGNED:'☑️ CHECKLIST DITUGASKAN',MENTION:'💬 ANDA DISEBUT',STOCK_REQUEST_CREATED:'📦 PERMINTAAN BARANG BARU',STOCK_REQUEST_ASSIGNED:'📦 PENUGASAN PEMENUHAN',STOCK_REQUEST_PROCESSING:'📦 BARANG SEDANG DIPROSES',STOCK_REQUEST_DELIVERED:'🚚 BARANG DIKIRIM',STOCK_REQUEST_RECEIVED:'📦 BARANG DITERIMA',STOCK_REQUEST_CLOSED:'✅ PERMINTAAN SELESAI'};
 const actions:Record<string,string>={ACTIVITY_ASSIGNED:'Silakan cek dan kerjakan penugasan Anda.',CHECKLIST_ASSIGNED:'Silakan kerjakan langkah checklist yang ditugaskan.',MENTION:'Silakan baca dan tanggapi diskusi.',STOCK_REQUEST_CREATED:'Silakan tentukan PIC pemenuhan dan proses kebutuhan outlet.',STOCK_REQUEST_ASSIGNED:'Silakan siapkan atau beli barang yang dibutuhkan.',STOCK_REQUEST_PROCESSING:'Barang sedang disiapkan atau dibeli.',STOCK_REQUEST_DELIVERED:'Silakan periksa jumlah barang dan konfirmasikan penerimaan.',STOCK_REQUEST_RECEIVED:s.remaining?'Masih ada sisa kebutuhan. Silakan lanjutkan pemenuhan.':'Penerimaan dan pencatatan stok telah dikonfirmasi oleh PIC outlet.',STOCK_REQUEST_CLOSED:'Permintaan telah ditutup oleh PIC outlet.'};
 const kind:Record<string,string>={TASK:'Tugas',STOCK_ALERT:'Kebutuhan barang',PURCHASE_REQUEST:'Pembelian'};
 const link=new URL('',baseUrl);link.searchParams.set(stock?'request':'item',(stock?source.stockRequestId:source.taskId)!);
 const deadline=s.dueAt?new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'long',timeStyle:'short'}).format(new Date(s.dueAt))+' WIB':null;
 const priority:Record<string,string>={NORMAL:'Normal',HIGH:'Tinggi',URGENT:'Urgent',LOW:'Rendah'};
 return [(headings[event]??'📋 PEMBARUAN')+' – FORU','Halo '+s.picName+',',...(s.actorName?['Oleh: '+s.actorName]:[]),
  (stock?'Barang':kind[s.kind??'']??'Tugas')+': '+s.title,...(s.number?['Permintaan: '+s.number]:[]),...(s.step?['Checklist: '+s.step]:[]),...(s.outlet?['Outlet: '+s.outlet]:[]),
  ...(s.quantity!==undefined?['Jumlah: '+s.quantity+' '+(s.unit??'')]:[]),...(s.remaining!==null&&s.remaining!==undefined?['Sisa kebutuhan: '+s.remaining+' '+(s.unit??'')]:[]),
  ...(s.priority?['Prioritas: '+(priority[s.priority]??s.priority)]:[]),...(deadline?['Deadline: '+deadline]:[]),...(s.description.trim()?[(event==='MENTION'?'Komentar':'Catatan')+':\n'+s.description]:[]),
  actions[event],link.toString(),'Pesan otomatis FORU Team Hub.'].filter(Boolean).join('\n\n');
}
