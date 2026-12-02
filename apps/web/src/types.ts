export type Role='OWNER'|'LEADER'|'STAFF';
export type Type='STOCK_ALERT'|'TASK'|'PURCHASE_REQUEST';
export type Status='OPEN'|'IN_PROGRESS'|'DONE';
export type Priority='URGENT'|'HIGH'|'NORMAL'|'LOW';
export interface Outlet {id:string;name:string;code:string;active:boolean;version:number;_count?:{users:number;activities:number};}
export interface User {id:string;name:string;username:string;role:Role;state:'DRAFT'|'INVITED'|'ACTIVE'|'SUSPENDED';workspace:'PILOT'|'DEMO';outletIds?:string[];version?:number;hasLogin?:boolean;outlets?:{outletId:string;outlet?:Outlet}[];}
export interface Bootstrap {user:User;outlets:Outlet[];users:User[];workspace:'PILOT'|'DEMO';canDemo:boolean;}
export interface Step {id:string;label:string;done:boolean;note:string;position:number;picId?:string|null;pic?:User|null;canCheck?:boolean;assignees?:{userId:string;user:User}[];description?:string;dueAt?:string|null;}
export interface Stock {currentStock:string;unit:string;minimumStock:string|null;condition:'LOW'|'OUT';replenishedQuantity:string|null;}
export interface Purchase {quantity:string;unit:string;purpose:string;estimatedPrice:string|null;actualAmount:string|null;purchasedQuantity:string|null;purchaseDate:string|null;sourceStockAlertId:string|null;}
export interface Attachment {id:string;fileName:string;mime:string;size:number;kind:string;createdAt:string;uploader?:User;}
export interface Activity {id:string;type:Type;title:string;description:string;category:string;outletId:string|null;picId:string|null;createdById:string;priority:Priority;status:Status;dueAt:string|null;completedAt:string|null;completionNotes:string;version:number;createdAt:string;updatedAt:string;outlet:Outlet|null;pic:User|null;createdBy:User;stock?:Stock|null;purchase?:Purchase|null;steps:Step[];canManage?:boolean;canDelete?:boolean;canView?:boolean;canEdit?:boolean;canWork?:boolean;canClose?:boolean;members?:{userId:string;user:User}[];progress?:{done:number;total:number;percent:number};allowDuplicate:boolean;templateId?:string;templateTitle?:string;archivedAt:string|null;_count:{comments:number;attachments:number};comments?:{id:string;body:string;createdAt:string;author:User|null;mentions?:{userId:string;user:User}[]}[];attachments?:Attachment[];history?:{id:string;action:string;message:string;createdAt:string;actor:User|null;previousValue:unknown;newValue:unknown}[];}
export interface Template {id:string;title:string;category:string;steps:{label:string}[];creatorId:string;creator?:User;version:number;outlets:{outletId:string;outlet:Outlet}[];}
export interface Filters {outletId:string;period:'all'|'today'|'week'|'month'|'custom';from:string;to:string;}
export interface Summary {stock:number;tasks:number;purchases:number;done:number;comparison:null|{stock:number;tasks:number;purchases:number;done:number};periodBasis:string;}
export interface Progress extends Omit<Outlet,'active'> {open:number;inProgress:number;done:number;overdue:number;active:number;total:number;}
export interface Notification {id:string;type:string;text:string;activityId:string|null;stockRequestId?:string|null;reportDate:string|null;readAt:string|null;createdAt:string;}
export interface Preference {remindHours:number;commentsEnabled:boolean;updatesEnabled:boolean;pushEnabled:boolean;quietEnabled:boolean;quietStart:number;quietEnd:number;showDetails:boolean;version:number;}
export interface Policy {remindersEnabled:boolean;escalationEnabled:boolean;digestEnabled:boolean;escalationMinutes:number;digestHour:number;digestMinute:number;version:number;}
export interface ListResult<T> {data:T[];meta:{total:number;page:number;pageSize:number;pages:number};}
