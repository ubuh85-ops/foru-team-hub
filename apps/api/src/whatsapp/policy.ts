import type {WhatsAppEvent,WhatsAppSetting} from '@prisma/client';

export function eventEnabled(setting:WhatsAppSetting|null,event:WhatsAppEvent){
 if(!setting?.enabled)return false;
 if(event==='DAILY_GROUP_SUMMARY')return setting.dailySummaryEnabled;
 if(event==='TASK_CREATED_WITH_PIC'||event==='TASK_INITIAL_PIC_ASSIGNED')return setting.newTaskEnabled;
 if(event==='MENTION')return setting.mentionEnabled;
 if(event.startsWith('STOCK_REQUEST_'))return setting.stockRequestEnabled;
 return setting.assignmentEnabled;
}
