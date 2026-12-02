import {AsyncLocalStorage} from 'node:async_hooks';
export const auditContext=new AsyncLocalStorage<{source:'WEB'|'MCP';requestId:string}>();
