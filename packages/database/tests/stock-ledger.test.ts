import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyStockMovement, StockError, type PrismaClient } from "../src/index";
import { makeInventoryItem, seededClient, unique } from "./helpers";

let prisma: PrismaClient;
beforeAll(async () => {
  prisma = await seededClient();
});
afterAll(() => prisma.$disconnect());

async function onHand(branchId: string, inventoryItemId: string) {
  const level = await prisma.stockLevel.findUniqueOrThrow({
    where: { branchId_inventoryItemId: { branchId, inventoryItemId } },
  });
  return level.quantityOnHand.toFixed(3);
}

describe("stock ledger", () => {
  it("adds and removes stock and records balance_after", async () => {
    const ids = await makeInventoryItem(prisma);
    const r1 = await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, type: "PURCHASE_RECEIPT", quantity: "25.500", referenceType: "GRN_ITEM", idempotencyKey: unique("GRN") }),
    );
    const r2 = await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, type: "PRODUCTION_CONSUMPTION", quantity: "-2.250", referenceType: "PRODUCTION_ITEM", idempotencyKey: unique("PROD") }),
    );
    expect(r1).toMatchObject({ applied: true, balanceAfter: "25.500" });
    expect(r2).toMatchObject({ applied: true, balanceAfter: "23.250" });
    expect(await onHand(ids.branchId, ids.inventoryItemId)).toBe("23.250");
  });

  it("never deducts twice for the same idempotency key (retries, double clicks)", async () => {
    const ids = await makeInventoryItem(prisma);
    await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, type: "OPENING_BALANCE", quantity: "10", referenceType: "OPENING", idempotencyKey: unique("OPEN") }),
    );
    const key = `SALE_POS:${unique("item")}`;
    const sale = { ...ids, type: "SALE_POS" as const, quantity: "-3", referenceType: "POS_SALE_ITEM", idempotencyKey: key };
    const first = await prisma.$transaction((tx) => applyStockMovement(tx, sale));
    const second = await prisma.$transaction((tx) => applyStockMovement(tx, sale));
    expect(first.applied).toBe(true);
    expect(second).toEqual({ applied: false, movementId: first.movementId, balanceAfter: "7.000" });
    expect(await onHand(ids.branchId, ids.inventoryItemId)).toBe("7.000");
    expect(await prisma.stockMovement.count({ where: { idempotencyKey: key } })).toBe(1);
  });

  it("is safe under concurrent duplicate submissions", async () => {
    const ids = await makeInventoryItem(prisma);
    await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, type: "OPENING_BALANCE", quantity: "10", referenceType: "OPENING", idempotencyKey: unique("OPEN") }),
    );
    const key = `SALE_POS:${unique("concurrent")}`;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        prisma.$transaction((tx) =>
          applyStockMovement(tx, { ...ids, type: "SALE_POS", quantity: "-1", referenceType: "POS_SALE_ITEM", idempotencyKey: key }),
        ),
      ),
    );
    const applied = results.filter((r) => r.status === "fulfilled" && r.value.applied);
    expect(applied).toHaveLength(1);
    expect(await onHand(ids.branchId, ids.inventoryItemId)).toBe("9.000");
  });

  it("serialises concurrent different sales without losing updates", async () => {
    const ids = await makeInventoryItem(prisma);
    await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, type: "OPENING_BALANCE", quantity: "100", referenceType: "OPENING", idempotencyKey: unique("OPEN") }),
    );
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        prisma.$transaction((tx) =>
          applyStockMovement(tx, { ...ids, type: "SALE_ONLINE", quantity: "-1.5", referenceType: "ORDER_ITEM", idempotencyKey: unique(`S${i}`) }),
        ),
      ),
    );
    expect(await onHand(ids.branchId, ids.inventoryItemId)).toBe("85.000");
  });

  it("refuses to take stock below zero", async () => {
    const ids = await makeInventoryItem(prisma);
    await expect(
      prisma.$transaction((tx) =>
        applyStockMovement(tx, { ...ids, type: "SALE_POS", quantity: "-1", referenceType: "POS_SALE_ITEM", idempotencyKey: unique("NEG") }),
      ),
    ).rejects.toBeInstanceOf(StockError);
  });

  it("moves batch quantities with the ledger and rejects over-consumption of a batch", async () => {
    const ids = await makeInventoryItem(prisma);
    const batch = await prisma.stockBatch.create({
      data: { ...ids, batchNumber: unique("B").slice(0, 32), initialQuantity: "5", quantityRemaining: "0", expiresAt: new Date(Date.now() + 86_400_000) },
    });
    await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, batchId: batch.id, type: "PURCHASE_RECEIPT", quantity: "5", referenceType: "GRN_ITEM", idempotencyKey: unique("GRN") }),
    );
    await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, batchId: batch.id, type: "SALE_POS", quantity: "-2", referenceType: "POS_SALE_ITEM", idempotencyKey: unique("S") }),
    );
    expect((await prisma.stockBatch.findUniqueOrThrow({ where: { id: batch.id } })).quantityRemaining.toFixed(3)).toBe("3.000");
    await expect(
      prisma.$transaction((tx) =>
        applyStockMovement(tx, { ...ids, batchId: batch.id, type: "SALE_POS", quantity: "-4", referenceType: "POS_SALE_ITEM", idempotencyKey: unique("S") }),
      ),
    ).rejects.toThrow();
  });

  it("keeps the ledger append-only (no UPDATE or DELETE)", async () => {
    const ids = await makeInventoryItem(prisma);
    const r = await prisma.$transaction((tx) =>
      applyStockMovement(tx, { ...ids, type: "OPENING_BALANCE", quantity: "1", referenceType: "OPENING", idempotencyKey: unique("OPEN") }),
    );
    await expect(prisma.stockMovement.update({ where: { id: r.movementId }, data: { reason: "tamper" } })).rejects.toThrow(/append-only/);
    await expect(prisma.stockMovement.delete({ where: { id: r.movementId } })).rejects.toThrow(/append-only/);
  });

  it("rolls back the movement when the surrounding business transaction fails", async () => {
    const ids = await makeInventoryItem(prisma);
    const key = unique("ROLLBACK");
    await expect(
      prisma.$transaction(async (tx) => {
        await applyStockMovement(tx, { ...ids, type: "ADJUSTMENT_IN", quantity: "4", referenceType: "ADJUSTMENT", idempotencyKey: key });
        throw new Error("payment failed");
      }),
    ).rejects.toThrow("payment failed");
    expect(await prisma.stockMovement.count({ where: { idempotencyKey: key } })).toBe(0);
  });
});
