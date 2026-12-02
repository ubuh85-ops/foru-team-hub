ALTER TABLE "Activity" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
CREATE INDEX "Activity_workspace_deletedAt_idx" ON "Activity"("workspace", "deletedAt");
ALTER TABLE "StockRequest" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
CREATE INDEX "StockRequest_workspace_deletedAt_idx" ON "StockRequest"("workspace", "deletedAt");
ALTER TABLE "ChecklistTemplate" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
CREATE INDEX "ChecklistTemplate_workspace_deletedAt_idx" ON "ChecklistTemplate"("workspace", "deletedAt");
