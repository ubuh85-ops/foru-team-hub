import { createServer } from "node:http";

const pageSize = 128;
const workspace = "PILOT";

export async function readStockCheck(db, stockTotals) {
  return db.$transaction(async (tx) => {
    const outlets = await tx.outlet.findMany({
      where: { workspace, active: true },
      select: { id: true, name: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    const counts = new Map(outlets.map((outlet) => [outlet.id, 0]));
    let checkedRequests = 0;
    let pendingStockRequests = 0;
    let after;
    for (;;) {
      const rows = await tx.stockRequest.findMany({
        where: {
          workspace,
          outletId: { in: [...counts.keys()] },
          deletedAt: null,
          status: { not: "CLOSED" },
          ...(after ? { id: { gt: after } } : {}),
        },
        select: {
          id: true,
          outletId: true,
          requestedQuantity: true,
          deliveries: {
            select: {
              stockInRecordedAt: true,
              receivedQuantity: true,
              deliveredQuantity: true,
            },
          },
        },
        orderBy: { id: "asc" },
        take: pageSize,
      });
      checkedRequests += rows.length;
      for (const row of rows) {
        const { remainingQuantity } = stockTotals(row);
        if (!Number.isFinite(remainingQuantity)) throw new Error("invalid remaining quantity");
        if (remainingQuantity <= 0) continue;
        counts.set(row.outletId, counts.get(row.outletId) + 1);
        pendingStockRequests += 1;
      }
      if (rows.length < pageSize) break;
      after = rows.at(-1).id;
    }
    return {
      source: "foru-team-hub",
      workspace,
      checkedRequests,
      pendingStockRequests,
      outlets: outlets.map(({ id, name }) => ({ id, name, pendingStockRequests: counts.get(id) })),
    };
  }, { isolationLevel: "RepeatableRead", maxWait: 2000, timeout: 10000 });
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(data));
}

export function createStockCheckServer(db, stockTotals) {
  return createServer({ requestTimeout: 12000, headersTimeout: 6000 }, async (request, response) => {
    if (request.url !== "/ops/stock-check") {
      sendJson(response, 404, { error: "not_found" });
      return;
    }
    if (request.method !== "GET") {
      response.setHeader("Allow", "GET");
      sendJson(response, 405, { error: "method_not_allowed" });
      return;
    }
    try {
      sendJson(response, 200, await readStockCheck(db, stockTotals));
    } catch {
      sendJson(response, 503, { error: "stock_check_unavailable" });
    }
  });
}

export function startStockCheckServer(db, stockTotals) {
  const server = createStockCheckServer(db, stockTotals);
  server.on("error", () => console.error("FORU internal stock check listener unavailable"));
  return server.listen(4091, "127.0.0.1");
}
