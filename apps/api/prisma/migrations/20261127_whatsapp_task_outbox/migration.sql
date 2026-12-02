ALTER TABLE "User" ADD COLUMN "whatsappNumber" TEXT;
ALTER TABLE "Activity" ADD COLUMN "whatsappInitialAssignmentAt" TIMESTAMPTZ(3);
CREATE TYPE "WhatsAppStatus" AS ENUM ('PENDING','PROCESSING','SENT','FAILED','RETRY','SKIPPED','UNKNOWN');
CREATE TYPE "WhatsAppEvent" AS ENUM ('TASK_CREATED_WITH_PIC','TASK_INITIAL_PIC_ASSIGNED');
CREATE TABLE "WhatsAppSetting" (
 "workspace" "Workspace" PRIMARY KEY, "enabled" BOOLEAN NOT NULL DEFAULT false,
 "newTaskEnabled" BOOLEAN NOT NULL DEFAULT true, "version" INTEGER NOT NULL DEFAULT 1,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE "WhatsAppNotification" (
 "id" TEXT PRIMARY KEY, "workspace" "Workspace" NOT NULL, "eventType" "WhatsAppEvent" NOT NULL,
 "taskId" TEXT, "recipientId" TEXT NOT NULL, "recipientNumber" TEXT,
 "message" TEXT NOT NULL DEFAULT '', "taskSnapshot" JSONB NOT NULL,
 "status" "WhatsAppStatus" NOT NULL DEFAULT 'PENDING', "attemptCount" INTEGER NOT NULL DEFAULT 0,
 "providerMessageId" TEXT, "providerResponse" JSONB, "lastError" TEXT,
 "safeToRetry" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "sentAt" TIMESTAMPTZ(3), "nextRetryAt" TIMESTAMPTZ(3),
 "leaseToken" TEXT, "leaseUntil" TIMESTAMPTZ(3), "isTest" BOOLEAN NOT NULL DEFAULT false,
 "idempotencyKey" TEXT NOT NULL, "version" INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX "WhatsAppNotification_idempotencyKey_key" ON "WhatsAppNotification"("idempotencyKey");
CREATE UNIQUE INDEX "WhatsAppNotification_taskId_recipientId_eventType_key" ON "WhatsAppNotification"("taskId","recipientId","eventType");
CREATE INDEX "WhatsAppNotification_status_nextRetryAt_idx" ON "WhatsAppNotification"("status","nextRetryAt");
CREATE INDEX "WhatsAppNotification_workspace_createdAt_idx" ON "WhatsAppNotification"("workspace","createdAt");

-- Existing assigned tasks have already passed their initial assignment.
UPDATE "Activity" a SET "whatsappInitialAssignmentAt"=a."createdAt"
WHERE a.type='TASK' AND a."whatsappInitialAssignmentAt" IS NULL AND (
 a."picId" IS NOT NULL OR EXISTS (SELECT 1 FROM "ActivityMember" m WHERE m."activityId"=a.id)
 OR EXISTS (SELECT 1 FROM "ActivityLog" l WHERE l."activityId"=a.id AND (
  (jsonb_typeof(l."previousValue"->'memberIds')='array' AND l."previousValue"->'memberIds'<>'[]'::jsonb)
  OR (jsonb_typeof(l."newValue"->'memberIds')='array' AND l."newValue"->'memberIds'<>'[]'::jsonb)
  OR jsonb_typeof(l."previousValue"->'picId')='string' OR jsonb_typeof(l."newValue"->'picId')='string'
  OR jsonb_typeof(l."previousValue"->'primary_pic_id')='string' OR jsonb_typeof(l."newValue"->'primary_pic_id')='string'
  OR (jsonb_typeof(l."previousValue"->'assigned_user_ids')='array' AND l."previousValue"->'assigned_user_ids'<>'[]'::jsonb)
  OR (jsonb_typeof(l."newValue"->'assigned_user_ids')='array' AND l."newValue"->'assigned_user_ids'<>'[]'::jsonb)
 ))
);
