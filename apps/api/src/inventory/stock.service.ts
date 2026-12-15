import { HttpStatus, Injectable } from "@nestjs/common";
import { applyStockMovement, Prisma, StockError, type StockMovementType } from "@erp/database";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";

type Tx = Prisma.TransactionClient;
type DecVal = Prisma.Decimal | string | number;
const D = (v: DecVal) => new Prisma.Decimal(v);
const ZERO = D(0);

export const UNIT_LABEL: Record<string, string> = { PIECE: "pcs", GRAM: "g", KILOGRAM: "kg", MILLILITRE: "ml", LITRE: "L", PACKET: "packets", BOX: "boxes", DOZEN: "dozen" };
/** "2.500" → "2.5", "3.000" → "3". */
export const qty = (d: Prisma.Decimal | string | number) => D(d).toDecimalPlaces(3).toString();

export interface TakenPart {
  batchId: string | null;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal | null;
}

interface RemoveInput {
  branchId: string;
  inventoryItemId: string;
  quantity: DecVal;
  type: StockMovementType;
  referenceType: string;
  referenceId?: string | null;
  /** Deterministic prefix; each batch part gets `<keyBase>:<batchId|free>`. A repeat call with the same base changes nothing. */
  keyBase: string;
  reason?: string | null;
  performedById?: string | null;
  /** Take only from this batch. */
  batchId?: string | null;
  /** Wastage and expiry write-offs may take from expired or quarantined batches (and do so first). */
  includeUnsellable?: boolean;
  now?: Date;
}

interface AddInput {
  branchId: string;
  inventoryItemId: string;
  quantity: DecVal;
  type: StockMovementType;
  referenceType: string;
  referenceId?: string | null;
  idempotencyKey: string;
  unitCost?: DecVal | null;
  reason?: string | null;
  performedById?: string | null;
  /** Start (or top up) a batch: for perishables, so first-expiry-first-out works. */
  batch?: { batchNumber?: string | null; manufacturedAt?: Date | null; expiresAt?: Date | null; goodsReceiptItemId?: string | null; productionBatchId?: string | null; quarantined?: boolean } | null;
  existingBatchId?: string | null;
}

/**
 * Every stock change in the API goes through here and on to `applyStockMovement` (the ledger):
 * first-expiry-first-out across batches, no negative stock, idempotent per source document,
 * weighted average cost, and plain-language errors.
 */
@Injectable()
export class StockService {
  constructor(private readonly prisma: PrismaService) {}

  /** Finished-goods items for every product size marked "track stock" (idempotent). */
  async syncFinishedItems(client: Tx | PrismaService = this.prisma): Promise<number> {
    return client.$executeRaw`
      INSERT INTO inventory_items (id, kind, name, sku, unit, product_variant_id, is_perishable, created_at, updated_at)
      SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), 'FINISHED_PRODUCT', CONCAT(p.name, ' (', v.name, ')'), v.sku, 'PIECE', v.id, 1, SYSUTCDATETIME(), SYSUTCDATETIME()
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      WHERE v.track_stock = 1 AND v.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM inventory_items i WITH (UPDLOCK, HOLDLOCK) WHERE i.product_variant_id = v.id OR i.sku = v.sku)`;
  }

  /**
   * What can be sold or used now, per item: on hand minus anything sitting in expired or quarantined batches.
   */
  async available(client: Tx | PrismaService, branchId: string, itemIds: string[], now = new Date()): Promise<Map<string, Prisma.Decimal>> {
    const out = new Map<string, Prisma.Decimal>(itemIds.map((id) => [id, ZERO]));
    if (!itemIds.length) return out;
    const rows = await client.$queryRaw<Array<{ id: string; available: Prisma.Decimal }>>`
      SELECT l.inventory_item_id AS id,
             l.quantity_on_hand - COALESCE((
               SELECT SUM(b.quantity_remaining) FROM stock_batches b
               WHERE b.branch_id = l.branch_id AND b.inventory_item_id = l.inventory_item_id
                 AND b.quantity_remaining > 0 AND (b.is_quarantined = 1 OR b.expires_at <= ${now})
             ), 0) AS available
      FROM stock_levels l
      WHERE l.branch_id = ${branchId} AND l.inventory_item_id IN (${Prisma.join(itemIds)})`;
    for (const r of rows) out.set(r.id, Prisma.Decimal.max(ZERO, D(r.available)));
    return out;
  }

  /** Sellable stock per product size (only sizes that track stock appear). */
  async availableForVariants(client: Tx | PrismaService, branchId: string, variantIds: string[], now = new Date()): Promise<Map<string, Prisma.Decimal>> {
    if (!variantIds.length) return new Map();
    const items = await client.inventoryItem.findMany({ where: { productVariantId: { in: variantIds }, productVariant: { trackStock: true } }, select: { id: true, productVariantId: true } });
    const tracked = await client.productVariant.findMany({ where: { id: { in: variantIds }, trackStock: true }, select: { id: true } });
    const avail = await this.available(client, branchId, items.map((i) => i.id), now);
    const out = new Map<string, Prisma.Decimal>(tracked.map((v) => [v.id, ZERO]));
    for (const i of items) out.set(i.productVariantId!, avail.get(i.id) ?? ZERO);
    return out;
  }

  /** Take stock out, oldest expiry first. Returns what was taken from which batch (for costing and reversal). */
  async remove(tx: Tx, input: RemoveInput): Promise<TakenPart[]> {
    const now = input.now ?? new Date();
    const want = D(input.quantity);
    if (want.lte(0)) throw AppException.validation([{ path: "quantity", message: "Must be more than 0" }]);

    // Already done (retry of the same document)? Return what it took.
    const done = await tx.stockMovement.findMany({ where: { idempotencyKey: { startsWith: `${input.keyBase}:` } } });
    if (done.length) return done.map((m) => ({ batchId: m.batchId, quantity: m.quantity.abs(), unitCost: m.unitCost }));

    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: input.inventoryItemId } });
    // Lock the balance row first so concurrent removals queue up behind each other.
    await tx.stockLevel.upsert({ where: { branchId_inventoryItemId: { branchId: input.branchId, inventoryItemId: item.id } }, create: { branchId: input.branchId, inventoryItemId: item.id }, update: {} });
    const [level] = await tx.$queryRaw<Array<{ quantity_on_hand: Prisma.Decimal }>>`
      SELECT quantity_on_hand FROM stock_levels WITH (UPDLOCK, ROWLOCK, HOLDLOCK) WHERE branch_id = ${input.branchId} AND inventory_item_id = ${item.id}`;
    const onHand = D(level!.quantity_on_hand);

    const batches = await tx.stockBatch.findMany({
      where: { branchId: input.branchId, inventoryItemId: item.id, quantityRemaining: { gt: 0 }, ...(input.batchId ? { id: input.batchId } : {}) },
      orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    });
    const allBatched = input.batchId
      ? (await tx.stockBatch.aggregate({ where: { branchId: input.branchId, inventoryItemId: item.id }, _sum: { quantityRemaining: true } }))._sum.quantityRemaining ?? ZERO
      : batches.reduce((s, b) => s.plus(b.quantityRemaining), ZERO);
    const unusable = (b: (typeof batches)[number]) => b.isQuarantined || (b.expiresAt !== null && b.expiresAt <= now);
    const usable = input.includeUnsellable ? [...batches.filter(unusable), ...batches.filter((b) => !unusable(b))] : batches.filter((b) => !unusable(b));
    const free = input.batchId ? ZERO : Prisma.Decimal.max(ZERO, onHand.minus(allBatched));

    const plan: TakenPart[] = [];
    let left = want;
    for (const b of usable) {
      if (left.lte(0)) break;
      const take = Prisma.Decimal.min(left, b.quantityRemaining);
      plan.push({ batchId: b.id, quantity: take, unitCost: b.unitCost });
      left = left.minus(take);
    }
    if (left.gt(0) && free.gt(0)) {
      const take = Prisma.Decimal.min(left, free);
      plan.push({ batchId: null, quantity: take, unitCost: item.averageCost });
      left = left.minus(take);
    }
    if (left.gt(0)) {
      const have = want.minus(left);
      const unit = UNIT_LABEL[item.unit] ?? "";
      throw new AppException("INSUFFICIENT_STOCK", have.gt(0) ? `Only ${qty(have)} ${unit} of ${item.name} in stock` : `${item.name} is out of stock`, HttpStatus.UNPROCESSABLE_ENTITY, [{ path: item.id, message: `available ${qty(have)}` }]);
    }

    for (const p of plan) {
      await this.apply(tx, {
        branchId: input.branchId,
        inventoryItemId: item.id,
        type: input.type,
        quantity: p.quantity.negated().toFixed(3),
        referenceType: input.referenceType,
        referenceId: input.referenceId ?? null,
        idempotencyKey: `${input.keyBase}:${p.batchId ?? "free"}`,
        batchId: p.batchId,
        unitCost: p.unitCost?.toFixed(4) ?? null,
        reason: input.reason ?? null,
        performedById: input.performedById ?? null,
      });
    }
    return plan;
  }

  /** Put stock in, optionally into a (new or existing) batch, and keep the item's average cost. */
  async add(tx: Tx, input: AddInput): Promise<{ applied: boolean; batchId: string | null }> {
    const amount = D(input.quantity);
    if (amount.lte(0)) throw AppException.validation([{ path: "quantity", message: "Must be more than 0" }]);
    const existing = await tx.stockMovement.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return { applied: false, batchId: existing.batchId };

    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: input.inventoryItemId } });
    let batchId = input.existingBatchId ?? null;
    if (!batchId && input.batch) {
      const number = input.batch.batchNumber?.trim() || autoBatchNumber();
      const found = await tx.stockBatch.findUnique({ where: { branchId_inventoryItemId_batchNumber: { branchId: input.branchId, inventoryItemId: item.id, batchNumber: number } } });
      if (found) {
        await tx.stockBatch.update({ where: { id: found.id }, data: { initialQuantity: { increment: amount } } });
        batchId = found.id;
      } else {
        const expiresAt = input.batch.expiresAt ?? (item.shelfLifeHours ? new Date((input.batch.manufacturedAt ?? new Date()).getTime() + item.shelfLifeHours * 3_600_000) : null);
        const b = await tx.stockBatch.create({
          data: {
            branchId: input.branchId,
            inventoryItemId: item.id,
            batchNumber: number,
            manufacturedAt: input.batch.manufacturedAt ?? null,
            expiresAt,
            initialQuantity: amount,
            quantityRemaining: 0,
            unitCost: input.unitCost != null ? D(input.unitCost) : null,
            goodsReceiptItemId: input.batch.goodsReceiptItemId ?? null,
            productionBatchId: input.batch.productionBatchId ?? null,
            isQuarantined: input.batch.quarantined ?? false,
          },
        });
        batchId = b.id;
      }
    }

    if (input.unitCost != null && ["PURCHASE_RECEIPT", "PRODUCTION_OUTPUT", "OPENING_BALANCE", "ADJUSTMENT_IN"].includes(input.type)) {
      const totals = await tx.stockLevel.aggregate({ where: { inventoryItemId: item.id }, _sum: { quantityOnHand: true } });
      const before = Prisma.Decimal.max(ZERO, totals._sum.quantityOnHand ?? ZERO);
      const oldAvg = item.averageCost ?? D(input.unitCost);
      const avg = before.plus(amount).isZero() ? D(input.unitCost) : oldAvg.times(before).plus(D(input.unitCost).times(amount)).dividedBy(before.plus(amount));
      await tx.inventoryItem.update({ where: { id: item.id }, data: { averageCost: avg.toDecimalPlaces(4), ...(input.type === "PURCHASE_RECEIPT" ? { lastPurchasePrice: D(input.unitCost) } : {}) } });
    }

    const r = await this.apply(tx, {
      branchId: input.branchId,
      inventoryItemId: item.id,
      type: input.type,
      quantity: amount.toFixed(3),
      referenceType: input.referenceType,
      referenceId: input.referenceId ?? null,
      idempotencyKey: input.idempotencyKey,
      batchId,
      unitCost: input.unitCost != null ? D(input.unitCost).toFixed(4) : null,
      reason: input.reason ?? null,
      performedById: input.performedById ?? null,
    });
    return { applied: r.applied, batchId };
  }

  /** Undo every removal recorded against a document line, back into the same batches. */
  async reverse(tx: Tx, referenceType: string, referenceId: string, type: StockMovementType, keyPrefix: string, performedById: string | null, reason: string): Promise<number> {
    const taken = await tx.stockMovement.findMany({ where: { referenceType, referenceId, quantity: { lt: 0 } } });
    let n = 0;
    for (const m of taken) {
      const r = await this.apply(tx, {
        branchId: m.branchId,
        inventoryItemId: m.inventoryItemId,
        type,
        quantity: m.quantity.abs().toFixed(3),
        referenceType,
        referenceId,
        idempotencyKey: `${keyPrefix}:${m.id}`,
        batchId: m.batchId,
        unitCost: m.unitCost?.toFixed(4) ?? null,
        reason,
        performedById,
      });
      if (r.applied) n++;
    }
    return n;
  }

  private async apply(tx: Tx, input: Parameters<typeof applyStockMovement>[1]) {
    try {
      return await applyStockMovement(tx, input);
    } catch (e) {
      if (e instanceof StockError) {
        const item = await tx.inventoryItem.findUnique({ where: { id: input.inventoryItemId }, select: { name: true } });
        throw new AppException("INSUFFICIENT_STOCK", `${item?.name ?? "This item"}: ${e.code === "INSUFFICIENT_BATCH" ? "the batch doesn't have that much left" : "not enough in stock"}`);
      }
      throw e;
    }
  }
}

function autoBatchNumber(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const ymd = ist.toISOString().slice(2, 10).replace(/-/g, "");
  return `B${ymd}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}
