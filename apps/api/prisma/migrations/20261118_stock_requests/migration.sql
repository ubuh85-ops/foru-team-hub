CREATE TYPE "StockRequestStatus" AS ENUM ('OPEN','PROCESSING','DELIVERED','RECEIVED','CLOSED');
ALTER TABLE "Notification" ADD COLUMN "stockRequestId" TEXT;
CREATE TABLE "StockRequest" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "sequence" SERIAL NOT NULL,
 "workspace" "Workspace" NOT NULL,
 "outletId" TEXT NOT NULL,
 "requesterId" TEXT NOT NULL,
 "fulfillmentPicId" TEXT,
 "itemName" TEXT NOT NULL,
 "unit" TEXT NOT NULL,
 "requestedQuantity" DECIMAL(14,3) NOT NULL,
 "priority" "Priority" NOT NULL DEFAULT 'NORMAL',
 "notes" TEXT NOT NULL DEFAULT '',
 "status" "StockRequestStatus" NOT NULL DEFAULT 'OPEN',
 "version" INTEGER NOT NULL DEFAULT 1,
 "closedAt" TIMESTAMPTZ(3),
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE "StockDelivery" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "requestId" TEXT NOT NULL,
 "deliveredQuantity" DECIMAL(14,3) NOT NULL,
 "deliveredById" TEXT NOT NULL,
 "deliveredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "receivedQuantity" DECIMAL(14,3),
 "receivedById" TEXT,
 "receivedAt" TIMESTAMPTZ(3),
 "stockInRecordedAt" TIMESTAMPTZ(3),
 "stockInReference" TEXT NOT NULL DEFAULT ''
);
CREATE TABLE "StockRequestLog" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "requestId" TEXT NOT NULL,
 "actorId" TEXT NOT NULL,
 "actorName" TEXT NOT NULL,
 "action" TEXT NOT NULL,
 "message" TEXT NOT NULL,
 "detail" JSONB,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "StockRequest_sequence_key" ON "StockRequest"("sequence");
CREATE INDEX "StockRequest_workspace_outletId_status_createdAt_idx" ON "StockRequest"("workspace","outletId","status","createdAt");
CREATE INDEX "StockRequest_workspace_requesterId_status_idx" ON "StockRequest"("workspace","requesterId","status");
CREATE INDEX "StockRequest_workspace_fulfillmentPicId_status_idx" ON "StockRequest"("workspace","fulfillmentPicId","status");
CREATE INDEX "StockDelivery_requestId_deliveredAt_idx" ON "StockDelivery"("requestId","deliveredAt");
CREATE INDEX "StockRequestLog_requestId_createdAt_idx" ON "StockRequestLog"("requestId","createdAt");
ALTER TABLE "StockRequest" ADD CONSTRAINT "StockRequest_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockRequest" ADD CONSTRAINT "StockRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockRequest" ADD CONSTRAINT "StockRequest_fulfillmentPicId_fkey" FOREIGN KEY ("fulfillmentPicId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockDelivery" ADD CONSTRAINT "StockDelivery_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "StockRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockRequestLog" ADD CONSTRAINT "StockRequestLog_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "StockRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_stockRequestId_fkey" FOREIGN KEY ("stockRequestId") REFERENCES "StockRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
