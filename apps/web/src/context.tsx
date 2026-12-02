import {createContext,useContext} from 'react';
import type {Activity,Bootstrap,Filters,Outlet,Template,User,Type} from './types';
import type {StockRequest} from './stock-requests';
export type Overlay={kind:'whatsapp'}|{kind:'trash'}|{kind:'stock-request-create';request?:StockRequest}|{kind:'stock-request-detail';id:string}|{kind:'create';type?:Type;activity?:Activity;reuse?:Activity;template?:Template;source?:Activity}|{kind:'detail';id:string}|{kind:'complete';activity:Activity}|{kind:'notifications'}|{kind:'preferences'}|{kind:'profile'}|{kind:'member';user?:User}|{kind:'outlet';outlet?:Outlet}|{kind:'code';user:User}|{kind:'template';template?:Template;activity?:Activity}|{kind:'automation';reportDate?:string};
export interface HubState {bootstrap:Bootstrap;filters:Filters;setFilters:(v:Partial<Filters>)=>void;open:(v:Overlay)=>void;close:()=>void;toast:(s:string)=>void;refresh:()=>Promise<void>;}
export const HubContext=createContext<HubState|null>(null);
export function useHub(){const h=useContext(HubContext);if(!h)throw Error('Hub context required');return h;}
