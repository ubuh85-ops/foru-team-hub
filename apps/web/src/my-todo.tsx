import {useEffect,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useSearchParams} from 'react-router-dom';
import {CheckSquare,Package,ShoppingCart,ChevronRight,CalendarDays} from 'lucide-react';
import {api,dateTime,params} from './api';
import {useHub} from './context';
import {Empty,ErrorState,Loading,PriorityBadge,StatusBadge} from './components';
import {RequestStatusBadge,type RequestStatus} from './stock-requests';
import {TrashButton} from './trash';
import type {ListResult,Priority,Status,Type} from './types';
import './tasks.css';

type Kind=Type|'STOCK_REQUEST';
interface Todo {id:string;title:string;kind:Kind;status:string;priority:Priority;dueAt:string|null;outlet:string;assignment:string;quantity:string|null;steps:{id:string;label:string;done:boolean}[];}
const labels={TASK:'Tugas',STOCK_ALERT:'Laporan stok',PURCHASE_REQUEST:'Pembelian',STOCK_REQUEST:'Kebutuhan barang',CHECKLIST:'Checklist saya'};
export function MyTodoPage(){
 const h=useHub(),[search,setSearch]=useSearchParams(),archived=search.get('archived')==='true';
 const [q,setQ]=useState(''),[outletId,setOutlet]=useState(''),[kind,setKind]=useState(''),[page,setPage]=useState(1);
 useEffect(()=>{const task=search.get('task');if(task){h.open({kind:'detail',id:task});const next=new URLSearchParams(search);next.delete('task');setSearch(next,{replace:true});}},[search,setSearch,h]);
 const filter={q,outletId,kind,archived:String(archived),page};
 const query=useQuery({queryKey:['my-todo',filter],queryFn:()=>api<ListResult<Todo>>('my-todo?'+params(filter))});
 useEffect(()=>{setPage(1);},[q,outletId,kind,archived]);
 useEffect(()=>{if(query.data&&page>query.data.meta.pages)setPage(query.data.meta.pages);},[query.data,page]);
 return <>
  <p className="my-todo-note">Semua penugasan Anda sebagai PIC, anggota, PIC checklist, PIC pemenuhan, atau PIC outlet. Diurutkan dari pembaruan terbaru.</p>
  <div className="task-toolbar"><div className="task-view-tabs" role="group" aria-label="Pekerjaan saya"><button aria-pressed={!archived} onClick={()=>setSearch({})}>Aktif</button><button aria-pressed={archived} onClick={()=>setSearch({archived:'true'})}>Arsip</button></div><TrashButton/></div>
  <div className="task-filters personal-task-filters"><input aria-label="Cari pekerjaan saya" placeholder="Cari pekerjaan atau checklist…" value={q} maxLength={100} onChange={e=>setQ(e.target.value)}/><select aria-label="Jenis pekerjaan" value={kind} onChange={e=>setKind(e.target.value)}><option value="">Semua jenis</option>{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><select aria-label="Outlet pekerjaan" value={outletId} onChange={e=>setOutlet(e.target.value)}><option value="">Semua outlet</option><option value="__general__">Umum · tanpa outlet</option>{h.bootstrap.outlets.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></div>
  {query.isPending?<Loading/>:query.isError?<ErrorState error={query.error} retry={()=>query.refetch()}/>:query.data.data.length?<div className="my-todo-cards">{query.data.data.map(a=>{const Icon=a.kind==='TASK'?CheckSquare:a.kind==='PURCHASE_REQUEST'?ShoppingCart:Package;return <button className="my-todo-card panel" key={a.kind+a.id} onClick={()=>h.open({kind:a.kind==='STOCK_REQUEST'?'stock-request-detail':'detail',id:a.id})}>
   <span className={'type-icon '+(a.kind==='TASK'?'task':a.kind==='PURCHASE_REQUEST'?'purchase':'stock')}><Icon size={22}/></span><span className="my-todo-main"><small>{labels[a.kind]} · {a.outlet}</small><strong>{a.title}</strong><small>{a.assignment}{a.quantity?' · '+a.quantity:''}</small>{a.steps.map(s=><small key={s.id}>{s.done?'✓':'○'} {s.label}</small>)}{a.dueAt&&<small><CalendarDays size={14}/> {dateTime(a.dueAt)} WIB</small>}</span>
   <span className="my-todo-badges"><PriorityBadge priority={a.priority}/>{a.kind==='STOCK_REQUEST'?<RequestStatusBadge status={a.status as RequestStatus}/>:<StatusBadge status={a.status as Status}/>}</span><ChevronRight size={17}/>
  </button>;})}</div>:<section className="panel"><Empty title={archived?'Belum ada pekerjaan Anda di Arsip':'Belum ada penugasan pada filter ini'} text="Pekerjaan yang selesai tersedia pada tab Arsip."/></section>}
  <div className="pagination"><span>{query.data?.meta.total||0} pekerjaan</span><div><button className="btn secondary" disabled={page===1||query.isFetching} onClick={()=>setPage(p=>p-1)}>Sebelumnya</button><span>{page} / {query.data?.meta.pages||1}</span><button className="btn secondary" disabled={page>=(query.data?.meta.pages||1)||query.isFetching} onClick={()=>setPage(p=>p+1)}>Berikutnya</button></div></div>
 </>;
}
