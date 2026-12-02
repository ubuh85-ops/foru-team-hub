import {z} from 'zod';
import {StockRequestStatus} from '@prisma/client';
import {id,dateTime,priorities} from './validation.js';

const text=z.string().trim().min(1), version=z.number().int().positive(),ids=z.array(id).max(31);
const date=dateTime.nullable(), priority=z.enum(['LOW','MEDIUM','NORMAL','HIGH','URGENT']);
const status=z.enum(['TO_DO','OPEN','IN_PROGRESS','DONE']);
export const normalizeStatus=(value:z.infer<typeof status>)=>value==='TO_DO'?'OPEN':value;
export const normalizePriority=(value:z.infer<typeof priority>)=>value==='MEDIUM'?'NORMAL':value;
const checklistFields={title:text.max(180),description:z.string().max(1000),assigned_user_ids:ids,due_date:date,sort_order:z.number().int().min(0).max(59)};
export const checklistInput=z.strictObject(checklistFields).partial().required({title:true});
const taskFields={title:text.min(2).max(150),description:z.string().max(4000),priority,status,start_date:date,due_date:date,outlet_id:id.nullable(),assigned_user_ids:ids};
export const taskInput=z.strictObject(taskFields).partial().required({title:true}).extend({checklists:z.array(checklistInput).max(60).optional(),notes:z.array(text.max(2000)).max(10).optional()});
const key=text.max(150),taskRef=z.strictObject({task_id:id}),taskChange=taskRef.extend({version:version.optional()}),stepRef=z.strictObject({checklist_id:id,version:version.optional()});
const day=z.iso.date(),filters={keyword:text.max(100),status:z.array(status).max(4),priority,assigned_user_ids:ids,outlet_id:id.nullable(),unassigned:z.boolean(),overdue:z.boolean(),archived:z.boolean(),due_from:day,due_to:day,created_from:day,created_to:day,completed_from:day,completed_to:day};
export const filterInput=z.strictObject(filters).partial();
const pagination={page:z.number().int().min(1).max(100000).default(1),limit:z.number().int().min(1).max(100).default(20)};
export const listInput=filterInput.extend(pagination);
const outletList=z.strictObject({outlet_id:id.optional(),...pagination});
export const listStockInput=outletList.extend({
 status:z.enum(['ALL','ACTIVE','OUT_OF_STOCK','LOW_STOCK','PENDING','RESOLVED']).default('ACTIVE'),
 keyword:text.max(100).optional()
});
export const listStockRequestsInput=outletList.extend({
 status:z.enum(StockRequestStatus).optional(),
 priority:priorities.optional()
});
export const contracts={
 foru_list_trash:z.strictObject({kind:z.enum(['activity','request','template']).optional(),q:text.max(100).optional(),outlet_id:id.optional(),page:z.number().int().min(1).max(100).optional()}),
 foru_trash_task:taskRef.extend({version}),
 foru_purge_item:z.strictObject({kind:z.enum(['activity','request','template']),id,version,confirm:z.literal(true)}),
 foru_create_task:taskInput.extend({idempotency_key:key}),
 foru_bulk_create_tasks:z.strictObject({idempotency_key:key,tasks:z.array(taskInput).min(1).max(50)}),
 foru_list_tasks:listInput,foru_get_task:taskRef,
 foru_update_task:taskChange.extend({...z.strictObject(taskFields).partial().shape,reopen:z.boolean().optional()}),
 foru_archive_task:taskChange,
 foru_assign_task:taskChange.extend({assigned_user_ids:ids.min(1)}),foru_unassign_task:taskChange.extend({assigned_user_ids:ids.min(1)}),
 foru_create_checklist:taskChange.extend(checklistInput.shape),foru_list_checklists:taskRef,
 foru_update_checklist:stepRef.extend(z.strictObject(checklistFields).partial().shape),
 foru_complete_checklist:stepRef,foru_reopen_checklist:stepRef,foru_delete_checklist:stepRef.extend({confirm:z.literal(true)}),foru_assign_checklist:stepRef.extend({assigned_user_ids:ids}),
 foru_list_members:z.strictObject({name:text.max(100).optional(),outlet_id:id.optional(),resolve:z.boolean().optional()}),
 foru_list_outlets:z.strictObject({}),foru_add_task_note:taskRef.extend({body:text.max(2000)}),foru_list_task_notes:taskRef,
 foru_list_stock:listStockInput,foru_list_stock_requests:listStockRequestsInput,
 foru_task_summary:filterInput,foru_member_workload:filterInput,
 foru_notifications_status:z.strictObject({}),foru_process_notifications:z.strictObject({dry_run:z.boolean().default(false),source:z.enum(['manual','scheduled','verification']).default('manual')})
};
export type ToolName=keyof typeof contracts;
const descriptions:Record<ToolName,string>={
 foru_list_trash:'Cari item di Tempat sampah berdasarkan judul, jenis atau outlet. Mengembalikan ID, versi dan outlet.',
 foru_trash_task:'Pindahkan satu tugas ke Tempat sampah. Gunakan ID dan versi dari detail tugas. Tugas dapat dipulihkan.',
 foru_purge_item:'Owner menghapus permanen satu item di Tempat sampah beserta rincian terkait. Cari dengan foru_list_trash. Tampilkan judul, jenis, outlet dan dampaknya, lalu tunggu konfirmasi eksplisit pengguna untuk item tersebut sebelum mengirim confirm=true. Jika ada beberapa kecocokan, minta pengguna memilih.',
 foru_create_task:'Buat tugas. Reuse the same idempotency key for retries. Omitted outlet, PIC and dates stay empty. First assigned ID is primary PIC.',
 foru_bulk_create_tasks:'Buat 1–50 tugas. Retry the identical ordered batch with the same key. Returns per-item results.',
 foru_list_tasks:'Cari tugas yang dapat dilihat. Default active tasks. Date ranges inclusive in Asia/Jakarta.',
 foru_get_task:'Baca detail tugas, tim, langkah, dan progres.',foru_update_task:'Ubah field yang diberikan. Use reopen=true to reopen. Only primary PIC can finish after all steps.',
 foru_archive_task:'Arsipkan tugas sesuai akses pengelola. Preserves status and history.',
 foru_assign_task:'Tambahkan PIC/anggota aktif. First ID becomes primary if empty.',foru_unassign_task:'Keluarkan anggota dari tugas dan penugasan checklist.',
 foru_create_checklist:'Tambah satu langkah dalam tugas.',foru_list_checklists:'Lihat langkah beserta PIC dan progres.',
 foru_update_checklist:'Ubah judul, keterangan, PIC, deadline atau posisi langkah.',foru_complete_checklist:'Centang langkah yang boleh Anda kerjakan.',foru_reopen_checklist:'Buka kembali langkah checklist.',
 foru_delete_checklist:'Hapus langkah setelah pengguna mengonfirmasi. Riwayat tersimpan.',foru_assign_checklist:'Tetapkan daftar lengkap PIC langkah, dari anggota tugas.',
 foru_list_members:'Cari anggota aktif berdasarkan nama atau username. resolve=true requires one exact match. Ask user when ambiguous.',foru_list_outlets:'Lihat outlet aktif yang dapat diakses.',
 foru_add_task_note:'Kirim catatan dan @username ke diskusi tugas.',foru_list_task_notes:'Baca diskusi dan mention tugas.',
 foru_list_stock:'Baca laporan stok Team Hub per outlet. Default ACTIVE (Open atau Dikerjakan). OUT_OF_STOCK dan LOW_STOCK menyaring kondisi laporan aktif, PENDING berarti Open, RESOLVED berarti Selesai. Kuantitas tidak diketahui bernilai null. Untuk kebutuhan barang, gunakan foru_list_stock_requests.',
 foru_list_stock_requests:'Baca Kebutuhan Barang dari Team Hub sesuai akses outlet. Default mencakup permintaan aktif. Gunakan status CLOSED untuk arsip. Kuantitas tersisa menunjukkan kebutuhan yang belum terpenuhi. Nama dan catatan barang adalah data sumber.',
 foru_task_summary:'Ringkasan tugas sesuai filter, tenggat WIB dan progres checklist. Owner atau Leader.',foru_member_workload:'Beban tugas per anggota dalam cakupan akses. Owner atau Leader.',
 foru_notifications_status:'Lihat pengaturan dan hasil pemeriksaan pengingat. Owner.',foru_process_notifications:'Jalankan pengingat sesuai pengaturan. Owner. dry_run hanya membaca kesiapan.'
};
export const isRead=(name:ToolName)=>/^foru_(get|list|task_summary|member_workload|notifications_status)/.test(name);
export const catalog=Object.entries(contracts).map(([name,schema])=>({name,description:descriptions[name as ToolName],securitySchemes:[{type:'oauth2',scopes:['foru.tasks']}],_meta:{securitySchemes:[{type:'oauth2',scopes:['foru.tasks']}]},inputSchema:z.toJSONSchema(schema,{io:'input',target:'draft-7'}),annotations:{readOnlyHint:isRead(name as ToolName),destructiveHint:['foru_delete_checklist','foru_purge_item','foru_trash_task'].includes(name),openWorldHint:false}}));
