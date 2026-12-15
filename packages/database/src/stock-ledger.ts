import { Prisma } from "./generated/prisma/client";
import type { StockMovementType } from "./enums";

/**
 * The ONLY sanctioned way to change stock. Must be called inside the same
 * database transaction as the business document that causes it (POS sale,
 * order dispatch, production completion, GRN posting...).
 *
 * Guarantees
 *  1. Idempotent: the caller passes a deterministic `idempotencyKey`
 *     (e.g. `SALE_POS:<posSaleItemId>`). If a movement with that key already
 *     exists, nothing changes and `applied: false` is returned. A retried
 *     request, a double click or a re-delivered job can never deduct twice.
 *  2. Serialised per item+branch: the stock_levels row is locked with
 *     WITH (UPDLOCK, ROWLOCK, HOLDLOCK), so concurrent sales cannot race the balance.
 *  3. No negative stock: rejected here and by a CHECK constraint.
 *  4. Batch aware: when `batchId` is given, the batch's remaining quantity
 *     moves with the ledger.
 */
export interface StockMovementInput {
  branchId: string;
  inventoryItemId: string;
  type: StockMovementType;
  /** Signed decimal string: "+2.500" adds, "-1" removes. */
  quantity: string;
  referenceType: string;
  referenceId?: string | null;
  idempotencyKey: string;
  batchId?: string | null;
  unitCost?: string | null;
  reason?: string | null;
  performedById?: string | null;
}

export interface StockMovementResult {
  applied: boolean;
  movementId: string;
  balanceAfter: string;
}

export class StockError extends Error {
  constructor(
    message: string,
    readonly code: "INSUFFICIENT_STOCK" | "INSUFFICIENT_BATCH" | "INVALID_QUANTITY",
  ) {
    super(message);
    this.name = "StockError";
  }
}

export async function applyStockMovement(
  tx: Prisma.TransactionClient,
  input: StockMovementInput,
): Promise<StockMovementResult> {
  const qty = new Prisma.Decimal(input.quantity);
  if (qty.isZero() || !qty.isFinite()) {
    throw new StockError("Stock movement quantity must be non-zero", "INVALID_QUANTITY");
  }

  // Ensure the balance row exists, then lock it for the rest of the transaction.
  await tx.stockLevel.upsert({
    where: { branchId_inventoryItemId: { branchId: input.branchId, inventoryItemId: input.inventoryItemId } },
    create: { branchId: input.branchId, inventoryItemId: input.inventoryItemId },
    update: {},
  });
  const locked = await tx.$queryRaw<{ id: string; quantity_on_hand: Prisma.Decimal }[]>`
    SELECT id, quantity_on_hand FROM stock_levels WITH (UPDLOCK, ROWLOCK, HOLDLOCK)
    WHERE branch_id = ${input.branchId} AND inventory_item_id = ${input.inventoryItemId}`;
  const level = locked[0];
  if (!level) throw new Error("stock level row vanished");

  // Idempotency check happens AFTER the lock, so two concurrent duplicates serialise here.
  const existing = await tx.stockMovement.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    return { applied: false, movementId: existing.id, balanceAfter: existing.balanceAfter.toFixed(3) };
  }

  const newBalance = new Prisma.Decimal(level.quantity_on_hand).plus(qty);
  if (newBalance.isNegative()) {
    throw new StockError(
      `Insufficient stock: on hand ${new Prisma.Decimal(level.quantity_on_hand).toFixed(3)}, requested ${qty.abs().toFixed(3)}`,
      "INSUFFICIENT_STOCK",
    );
  }

  if (input.batchId) {
    // Conditional update: fails (count 0) instead of going negative.
    const updated = qty.isNegative()
      ? await tx.stockBatch.updateMany({
          where: { id: input.batchId, quantityRemaining: { gte: qty.abs() } },
          data: { quantityRemaining: { decrement: qty.abs() } },
        })
      : await tx.stockBatch.updateMany({
          where: { id: input.batchId },
          data: { quantityRemaining: { increment: qty } },
        });
    if (updated.count !== 1) {
      throw new StockError("Batch does not have enough remaining quantity", "INSUFFICIENT_BATCH");
    }
  }

  const movement = await tx.stockMovement.create({
    data: {
      branchId: input.branchId,
      inventoryItemId: input.inventoryItemId,
      batchId: input.batchId ?? null,
      type: input.type,
      quantity: qty,
      balanceAfter: newBalance,
      unitCost: input.unitCost ?? null,
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      idempotencyKey: input.idempotencyKey,
      reason: input.reason ?? null,
      performedById: input.performedById ?? null,
    },
  });

  await tx.stockLevel.update({
    where: { id: level.id },
    data: { quantityOnHand: newBalance, version: { increment: 1 } },
  });

  return { applied: true, movementId: movement.id, balanceAfter: newBalance.toFixed(3) };
}
