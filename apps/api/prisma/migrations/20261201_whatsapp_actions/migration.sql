ALTER TYPE "WhatsAppEvent" ADD VALUE 'ACTIVITY_ASSIGNED';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'CHECKLIST_ASSIGNED';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'MENTION';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'STOCK_REQUEST_CREATED';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'STOCK_REQUEST_ASSIGNED';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'STOCK_REQUEST_PROCESSING';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'STOCK_REQUEST_DELIVERED';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'STOCK_REQUEST_RECEIVED';
ALTER TYPE "WhatsAppEvent" ADD VALUE 'STOCK_REQUEST_CLOSED';
ALTER TABLE "WhatsAppSetting"
 ADD COLUMN "assignmentEnabled" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "mentionEnabled" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "stockRequestEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WhatsAppNotification"
 ADD COLUMN "stockRequestId" TEXT,
 ADD COLUMN "commentId" TEXT,
 ADD COLUMN "stepId" TEXT;
-- Keep the stable unique idempotency key; assignments and mentions can recur.
DROP INDEX "WhatsAppNotification_taskId_recipientId_eventType_key";
CREATE INDEX "WhatsAppNotification_taskId_recipientId_eventType_idx" ON "WhatsAppNotification"("taskId","recipientId","eventType");
CREATE INDEX "WhatsAppNotification_stockRequestId_createdAt_idx" ON "WhatsAppNotification"("stockRequestId","createdAt");
