ALTER TYPE "WhatsAppEvent" ADD VALUE 'DAILY_GROUP_SUMMARY';
ALTER TABLE "WhatsAppSetting"
 ADD COLUMN "dailySummaryEnabled" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "dailySummaryHour" INTEGER NOT NULL DEFAULT 9,
 ADD COLUMN "dailySummaryMinute" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "dailySummarySince" TIMESTAMPTZ(3);
ALTER TABLE "WhatsAppSetting" ADD CONSTRAINT "WhatsAppSetting_daily_time_check"
 CHECK ("dailySummaryHour" BETWEEN 0 AND 23 AND "dailySummaryMinute" BETWEEN 0 AND 59);
ALTER TABLE "WhatsAppNotification" ALTER COLUMN "recipientId" DROP NOT NULL;
ALTER TABLE "WhatsAppNotification" ADD COLUMN "groupId" TEXT, ADD COLUMN "summaryDate" TEXT;
ALTER TABLE "WhatsAppNotification" ADD CONSTRAINT "WhatsAppNotification_target_check"
 CHECK (("eventType"::text='DAILY_GROUP_SUMMARY' AND "recipientId" IS NULL AND "groupId" IS NOT NULL AND "summaryDate" IS NOT NULL)
 OR ("eventType"::text<>'DAILY_GROUP_SUMMARY' AND "recipientId" IS NOT NULL AND "groupId" IS NULL AND "summaryDate" IS NULL));
