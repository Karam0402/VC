import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { inventoryItemSchema, inventoryQuerySchema, movementQuerySchema, receiveTransferSchema, stockAdjustmentSchema, stockCountSchema, transferSchema, updateInventoryItemSchema, wastageSchema } from "@erp/validation";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { DocumentNumberService } from "../common/document-number.service";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { branchFor, istDayStart } from "./branch";
import { qty, StockService, UNIT_LABEL } from "./stock.service";

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const ZERO = D(0);
const money = (d: Prisma.Decimal | null | undefined) => (d ? d.toDecimalPlaces(2).toFixed(2) : null);
const dateOnly = (s: string | undefined) => (s ? new Date(`${s}T00:00:00Z`) : null);
const expiryOf = (s: string | undefined) => (s ? new Date(`${s}T23:59:59+05:30`) : null);

const writeOffSchema = z.object({ notes: z.string().trim().max(300).optional() });

@ApiTags("inventory")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.INVENTORY_VIEW)
@Controller("inventory")
export class InventoryController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ items

  /** Stock list for the branch: on hand, usable now, low-stock flag, value and what is near expiry. */
  @Get("items")
  @ApiZodQuery(inventoryQuerySchema)
  async list(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(inventoryQuerySchema)) q: z.infer<typeof inventoryQuerySchema>) {
    await this.stock.syncFinishedItems();
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.InventoryItemWhereInput = {
      deletedAt: null,
      ...(q.active === "all" ? {} : { isActive: q.active === "true" }),
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { sku: { contains: q.q, mode: "insensitive" } }, { ingredient: { category: { contains: q.q, mode: "insensitive" } } }] } : {}),
      // Finished goods only while their product size still tracks stock.
      AND: [{ OR: [{ kind: { not: "FINISHED_PRODUCT" } }, { productVariant: { trackStock: true, deletedAt: null } }] }],
    };
    const all = await this.prisma.inventoryItem.findMany({ where, include: { ingredient: { select: { category: true } }, stockLevels: { where: { branchId } } }, orderBy: [{ kind: "asc" }, { name: "asc" }] });
    const rows = await this.present(branchId, all);
    const filtered = q.low === "true" ? rows.filter((r) => r.low) : rows;
    const page = filtered.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    const value = rows.reduce((s, r) => s.plus(D(r.stockValue ?? 0)), ZERO);
    return { data: page, meta: { ...pageMeta(q.page, q.pageSize, filtered.length), lowCount: rows.filter((r) => r.low).length, nearExpiryCount: rows.filter((r) => Number(r.nearExpiry) > 0 || Number(r.expired) > 0).length, stockValue: value.toFixed(2) } };
  }

  private async present(branchId: string, items: Array<Prisma.InventoryItemGetPayload<{ include: { ingredient: { select: { category: true } }; stockLevels: true } }>>, now = new Date()) {
    const ids = items.map((i) => i.id);
    const available = await this.stock.available(this.prisma, branchId, ids, now);
    const soon = ids.length
      ? await this.prisma.$queryRaw<Array<{ id: string; near: Prisma.Decimal; expired: Prisma.Decimal }>>`
          SELECT b.inventory_item_id AS id,
                 COALESCE(SUM(b.quantity_remaining) FILTER (WHERE b.expires_at > ${now} AND b.expires_at <= ${now}::timestamptz + make_interval(hours => i.near_expiry_hours)), 0) AS near,
                 COALESCE(SUM(b.quantity_remaining) FILTER (WHERE b.expires_at <= ${now}), 0) AS expired
          FROM stock_batches b JOIN inventory_items i ON i.id = b.inventory_item_id
          WHERE b.branch_id = ${branchId}::uuid AND b.quantity_remaining > 0 AND b.inventory_item_id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
          GROUP BY b.inventory_item_id`
      : [];
    const soonBy = new Map(soon.map((s) => [s.id, s]));
    return items.map((i) => {
      const onHand = i.stockLevels[0]?.quantityOnHand ?? ZERO;
      const avail = available.get(i.id) ?? ZERO;
      return {
        id: i.id,
        kind: i.kind,
        name: i.name,
        sku: i.sku,
        unit: i.unit,
        unitLabel: UNIT_LABEL[i.unit] ?? i.unit,
        category: i.ingredient?.category ?? null,
        productVariantId: i.productVariantId,
        onHand: qty(onHand),
        available: qty(avail),
        reorderLevel: qty(i.reorderLevel),
        reorderQuantity: i.reorderQuantity ? qty(i.reorderQuantity) : null,
        low: i.isActive && D(i.reorderLevel).gt(0) && avail.lte(i.reorderLevel),
        isPerishable: i.isPerishable,
        shelfLifeHours: i.shelfLifeHours,
        nearExpiryHours: i.nearExpiryHours,
        nearExpiry: qty(soonBy.get(i.id)?.near ?? 0),
        expired: qty(soonBy.get(i.id)?.expired ?? 0),
        averageCost: i.averageCost ? i.averageCost.toFixed(4) : null,
        lastPurchasePrice: i.lastPurchasePrice ? i.lastPurchasePrice.toFixed(4) : null,
        stockValue: i.averageCost ? money(onHand.times(i.averageCost)) : null,
        isActive: i.isActive,
      };
    });
  }

  @Get("items/:id")
  async detail(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const branchId = await branchFor(this.prisma, auth);
    const item = await this.prisma.inventoryItem.findFirst({ where: { id, deletedAt: null }, include: { ingredient: { include: { defaultSupplier: { select: { id: true, name: true } } } }, stockLevels: { where: { branchId } } } });
    if (!item) throw AppException.notFound("Item");
    const [row] = await this.present(branchId, [item]);
    const now = new Date();
    const [batches, movements] = await Promise.all([
      this.prisma.stockBatch.findMany({ where: { branchId, inventoryItemId: id, quantityRemaining: { gt: 0 } }, orderBy: [{ expiresAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] }),
      this.prisma.stockMovement.findMany({ where: { branchId, inventoryItemId: id }, orderBy: { createdAt: "desc" }, take: 50, include: { batch: { select: { batchNumber: true } } } }),
    ]);
    const people = await this.names(movements.map((m) => m.performedById));
    return {
      data: {
        ...row,
        ingredient: item.ingredient ? { category: item.ingredient.category, isAllergen: item.ingredient.isAllergen, containsEgg: item.ingredient.containsEgg, storageNotes: item.ingredient.storageNotes, defaultSupplier: item.ingredient.defaultSupplier } : null,
        batches: batches.map((b) => ({ id: b.id, batchNumber: b.batchNumber, manufacturedAt: b.manufacturedAt, expiresAt: b.expiresAt, remaining: qty(b.quantityRemaining), initial: qty(b.initialQuantity), unitCost: b.unitCost?.toFixed(4) ?? null, quarantined: b.isQuarantined, expired: !!b.expiresAt && b.expiresAt <= now })),
        movements: movements.map((m) => this.presentMovement(m, people)),
      },
    };
  }

  private async names(ids: Array<string | null>) {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    const users = unique.length ? await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true, email: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName ?? u.email ?? "Staff"]));
  }

  private presentMovement(m: Prisma.StockMovementGetPayload<{ include: { batch: { select: { batchNumber: true } } } }> & { inventoryItem?: { name: string; unit: string } }, people: Map<string, string>) {
    return {
      id: m.id,
      at: m.createdAt,
      type: m.type,
      quantity: qty(m.quantity),
      balanceAfter: qty(m.balanceAfter),
      batch: m.batch?.batchNumber ?? null,
      unitCost: m.unitCost?.toFixed(4) ?? null,
      reference: { type: m.referenceType, id: m.referenceId },
      reason: m.reason,
      by: m.performedById ? (people.get(m.performedById) ?? null) : null,
      ...(m.inventoryItem ? { item: { id: m.inventoryItemId, name: m.inventoryItem.name, unitLabel: UNIT_LABEL[m.inventoryItem.unit] ?? m.inventoryItem.unit } } : {}),
    };
  }

  @Post("items")
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @ApiZodBody(inventoryItemSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(inventoryItemSchema)) b: z.infer<typeof inventoryItemSchema>) {
    if (b.defaultSupplierId) await this.supplier(b.defaultSupplierId);
    try {
      const item = await this.prisma.inventoryItem.create({
        data: {
          kind: b.kind,
          name: b.name,
          sku: b.sku,
          unit: b.unit,
          reorderLevel: D(b.reorderLevel),
          reorderQuantity: b.reorderQuantity ? D(b.reorderQuantity) : null,
          isPerishable: b.isPerishable,
          shelfLifeHours: b.shelfLifeHours ?? null,
          nearExpiryHours: b.nearExpiryHours,
          ...(b.kind === "RAW_MATERIAL" ? { ingredient: { create: { category: b.category ?? null, defaultSupplierId: b.defaultSupplierId ?? null, isAllergen: b.isAllergen, containsEgg: b.containsEgg, storageNotes: b.storageNotes ?? null } } } : {}),
        },
      });
      await this.audit.log({ actorId: auth.userId, action: "inventory_item.create", entityType: "inventory_item", entityId: item.id, after: { name: item.name, sku: item.sku } });
      return this.detail(auth, item.id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw AppException.conflict("SKU_TAKEN", "Another item already uses this SKU");
      throw e;
    }
  }

  private async supplier(id: string) {
    const s = await this.prisma.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!s) throw AppException.validation([{ path: "defaultSupplierId", message: "Supplier not found" }]);
    return s;
  }

  @Patch("items/:id")
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @ApiZodBody(updateInventoryItemSchema)
  async update(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateInventoryItemSchema)) b: z.infer<typeof updateInventoryItemSchema>) {
    const item = await this.prisma.inventoryItem.findFirst({ where: { id, deletedAt: null }, include: { ingredient: true } });
    if (!item) throw AppException.notFound("Item");
    const finished = item.kind === "FINISHED_PRODUCT";
    if (finished && (b.name !== undefined || b.sku !== undefined || b.unit !== undefined)) throw new AppException("MANAGED_BY_PRODUCT", "Change the name, SKU and unit of finished goods on the product page");
    if (b.defaultSupplierId) await this.supplier(b.defaultSupplierId);
    try {
      await this.prisma.inventoryItem.update({
        where: { id },
        data: {
          ...(b.name !== undefined ? { name: b.name } : {}),
          ...(b.sku !== undefined ? { sku: b.sku } : {}),
          ...(b.unit !== undefined ? { unit: b.unit } : {}),
          ...(b.reorderLevel !== undefined ? { reorderLevel: D(b.reorderLevel) } : {}),
          ...(b.reorderQuantity !== undefined ? { reorderQuantity: b.reorderQuantity ? D(b.reorderQuantity) : null } : {}),
          ...(b.isPerishable !== undefined ? { isPerishable: b.isPerishable } : {}),
          ...(b.shelfLifeHours !== undefined ? { shelfLifeHours: b.shelfLifeHours } : {}),
          ...(b.nearExpiryHours !== undefined ? { nearExpiryHours: b.nearExpiryHours } : {}),
          ...(b.isActive !== undefined ? { isActive: b.isActive } : {}),
          ...(item.ingredient && (b.category !== undefined || b.defaultSupplierId !== undefined || b.isAllergen !== undefined || b.containsEgg !== undefined || b.storageNotes !== undefined)
            ? {
                ingredient: {
                  update: {
                    ...(b.category !== undefined ? { category: b.category || null } : {}),
                    ...(b.defaultSupplierId !== undefined ? { defaultSupplierId: b.defaultSupplierId } : {}),
                    ...(b.isAllergen !== undefined ? { isAllergen: b.isAllergen } : {}),
                    ...(b.containsEgg !== undefined ? { containsEgg: b.containsEgg } : {}),
                    ...(b.storageNotes !== undefined ? { storageNotes: b.storageNotes || null } : {}),
                  },
                },
              }
            : {}),
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw AppException.conflict("SKU_TAKEN", "Another item already uses this SKU");
      throw e;
    }
    await this.audit.log({ actorId: auth.userId, action: "inventory_item.update", entityType: "inventory_item", entityId: id, after: b });
    return this.detail(auth, id);
  }

  // --------------------------------------------------------------- ledger

  @Get("movements")
  @ApiZodQuery(movementQuerySchema)
  async movements(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(movementQuerySchema)) q: z.infer<typeof movementQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.StockMovementWhereInput = {
      branchId,
      ...(q.itemId ? { inventoryItemId: q.itemId } : {}),
      ...(q.type ? { type: q.type as Prisma.StockMovementWhereInput["type"] } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: istDayStart(q.from) } : {}), ...(q.to ? { lt: new Date(istDayStart(q.to).getTime() + 86_400_000) } : {}) } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.stockMovement.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { batch: { select: { batchNumber: true } }, inventoryItem: { select: { name: true, unit: true } } } }),
      this.prisma.stockMovement.count({ where }),
    ]);
    const people = await this.names(rows.map((r) => r.performedById));
    return { data: rows.map((m) => this.presentMovement(m, people)), meta: pageMeta(q.page, q.pageSize, total) };
  }

  // ---------------------------------------------------------- adjustments

  @Post("adjustments")
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @ApiZodBody(stockAdjustmentSchema)
  async adjust(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(stockAdjustmentSchema)) b: z.infer<typeof stockAdjustmentSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const item = await this.prisma.inventoryItem.findFirst({ where: { id: b.inventoryItemId, deletedAt: null } });
    if (!item) throw AppException.notFound("Item");
    const ref = crypto.randomUUID();
    await this.prisma.$transaction(async (tx) => {
      if (b.direction === "IN") {
        await this.stock.add(tx, {
          branchId,
          inventoryItemId: item.id,
          quantity: b.quantity,
          type: b.opening ? "OPENING_BALANCE" : "ADJUSTMENT_IN",
          referenceType: "ADJUSTMENT",
          referenceId: ref,
          idempotencyKey: `ADJ:${ref}`,
          unitCost: b.unitCost ?? null,
          reason: b.reason,
          performedById: auth.userId,
          batch: item.isPerishable || b.batch?.batchNumber || b.batch?.expiresAt ? { batchNumber: b.batch?.batchNumber ?? null, manufacturedAt: dateOnly(b.batch?.manufacturedAt), expiresAt: expiryOf(b.batch?.expiresAt) } : null,
        });
      } else {
        await this.stock.remove(tx, { branchId, inventoryItemId: item.id, quantity: b.quantity, type: "ADJUSTMENT_OUT", referenceType: "ADJUSTMENT", referenceId: ref, keyBase: `ADJ:${ref}`, reason: b.reason, performedById: auth.userId, includeUnsellable: true });
      }
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "stock.adjust", entityType: "inventory_item", entityId: item.id, after: { direction: b.direction, quantity: b.quantity, reason: b.reason } });
    return this.detail(auth, item.id);
  }

  /** Physical count: posts the difference between the count and the system figure. */
  @Post("counts")
  @RequirePermissions(PERMISSIONS.INVENTORY_ADJUST)
  @ApiZodBody(stockCountSchema)
  async count(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(stockCountSchema)) b: z.infer<typeof stockCountSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const item = await this.prisma.inventoryItem.findFirst({ where: { id: b.inventoryItemId, deletedAt: null } });
    if (!item) throw AppException.notFound("Item");
    const ref = crypto.randomUUID();
    let diff = ZERO;
    await this.prisma.$transaction(async (tx) => {
      await tx.stockLevel.upsert({ where: { branchId_inventoryItemId: { branchId, inventoryItemId: item.id } }, create: { branchId, inventoryItemId: item.id }, update: {} });
      const [level] = await tx.$queryRaw<Array<{ q: Prisma.Decimal }>>`SELECT quantity_on_hand AS q FROM stock_levels WHERE branch_id = ${branchId}::uuid AND inventory_item_id = ${item.id}::uuid FOR UPDATE`;
      diff = D(b.countedQuantity).minus(level!.q);
      const reason = `Stock count: ${b.reason}`;
      if (diff.gt(0)) await this.stock.add(tx, { branchId, inventoryItemId: item.id, quantity: diff, type: "ADJUSTMENT_IN", referenceType: "STOCK_COUNT", referenceId: ref, idempotencyKey: `COUNT:${ref}`, reason, performedById: auth.userId });
      else if (diff.lt(0)) await this.stock.remove(tx, { branchId, inventoryItemId: item.id, quantity: diff.abs(), type: "ADJUSTMENT_OUT", referenceType: "STOCK_COUNT", referenceId: ref, keyBase: `COUNT:${ref}`, reason, performedById: auth.userId, includeUnsellable: true });
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "stock.count", entityType: "inventory_item", entityId: item.id, after: { counted: b.countedQuantity, difference: qty(diff) } });
    return { data: { difference: qty(diff), item: (await this.detail(auth, item.id)).data } };
  }

  /** Wastage (burnt, damaged, spilt...) with its cost, from the oldest stock first. */
  @Post("wastage")
  @RequirePermissions(PERMISSIONS.INVENTORY_WASTAGE)
  @ApiZodBody(wastageSchema)
  async wastage(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(wastageSchema)) b: z.infer<typeof wastageSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const item = await this.prisma.inventoryItem.findFirst({ where: { id: b.inventoryItemId, deletedAt: null } });
    if (!item) throw AppException.notFound("Item");
    await this.prisma.$transaction(async (tx) => {
      const w = await tx.productionWastage.create({ data: { inventoryItemId: item.id, quantity: D(b.quantity), reason: b.reason, notes: b.notes ?? null, recordedById: auth.userId } });
      const parts = await this.stock.remove(tx, { branchId, inventoryItemId: item.id, quantity: b.quantity, type: b.reason === "EXPIRED" ? "EXPIRED" : "WASTAGE", referenceType: "WASTAGE", referenceId: w.id, keyBase: `WASTE:${w.id}`, reason: b.notes ?? b.reason, performedById: auth.userId, batchId: b.batchId ?? null, includeUnsellable: true });
      const cost = parts.reduce((s, p) => s.plus(p.quantity.times(p.unitCost ?? item.averageCost ?? 0)), ZERO);
      await tx.productionWastage.update({ where: { id: w.id }, data: { costAmount: cost.toDecimalPlaces(2) } });
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "stock.wastage", entityType: "inventory_item", entityId: item.id, after: b });
    return this.detail(auth, item.id);
  }

  /** Batches that expire soon or already have, with what is left in them. */
  @Get("expiring")
  async expiring(@CurrentUser() auth: AuthContext, @Query("withinHours") within?: string) {
    const branchId = await branchFor(this.prisma, auth);
    const hours = Math.min(24 * 30, Math.max(1, Number(within) || 48));
    const now = new Date();
    const rows = await this.prisma.stockBatch.findMany({
      where: { branchId, quantityRemaining: { gt: 0 }, expiresAt: { not: null, lte: new Date(now.getTime() + hours * 3_600_000) } },
      orderBy: { expiresAt: "asc" },
      include: { inventoryItem: { select: { id: true, name: true, unit: true, averageCost: true } } },
      take: 200,
    });
    return {
      data: rows.map((b) => ({
        id: b.id,
        item: { id: b.inventoryItem.id, name: b.inventoryItem.name, unitLabel: UNIT_LABEL[b.inventoryItem.unit] ?? b.inventoryItem.unit },
        batchNumber: b.batchNumber,
        expiresAt: b.expiresAt,
        expired: b.expiresAt! <= now,
        remaining: qty(b.quantityRemaining),
        value: money(b.quantityRemaining.times(b.unitCost ?? b.inventoryItem.averageCost ?? 0)),
      })),
    };
  }

  /** Throw away what is left in an expired (or quarantined) batch. */
  @Post("batches/:id/write-off")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.INVENTORY_WASTAGE)
  @ApiZodBody(writeOffSchema)
  async writeOff(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(writeOffSchema)) b: z.infer<typeof writeOffSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const batch = await this.prisma.stockBatch.findFirst({ where: { id, branchId } });
    if (!batch) throw AppException.notFound("Batch");
    if (batch.quantityRemaining.lte(0)) throw AppException.conflict("BATCH_EMPTY", "Nothing is left in this batch");
    const expired = !!batch.expiresAt && batch.expiresAt <= new Date();
    if (!expired && !batch.isQuarantined) throw new AppException("NOT_EXPIRED", "This batch hasn't expired. Record wastage instead if it is spoilt.");
    await this.prisma.$transaction(async (tx) => {
      const w = await tx.productionWastage.create({ data: { inventoryItemId: batch.inventoryItemId, quantity: batch.quantityRemaining, reason: expired ? "EXPIRED" : "QUALITY_REJECTED", notes: b.notes ?? `Batch ${batch.batchNumber} written off`, recordedById: auth.userId } });
      const parts = await this.stock.remove(tx, { branchId, inventoryItemId: batch.inventoryItemId, quantity: batch.quantityRemaining, type: expired ? "EXPIRED" : "WASTAGE", referenceType: "WASTAGE", referenceId: w.id, keyBase: `WRITEOFF:${batch.id}`, reason: w.notes, performedById: auth.userId, batchId: batch.id, includeUnsellable: true });
      const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: batch.inventoryItemId } });
      await tx.productionWastage.update({ where: { id: w.id }, data: { costAmount: parts.reduce((s, p) => s.plus(p.quantity.times(p.unitCost ?? item.averageCost ?? 0)), ZERO).toDecimalPlaces(2) } });
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "stock.write_off", entityType: "stock_batch", entityId: id });
    return this.expiring(auth, "720");
  }

  // ------------------------------------------------------------ transfers

  /** Branches stock can be sent to (names only). */
  @Get("branches")
  async branches(@CurrentUser() auth: AuthContext) {
    const mine = await branchFor(this.prisma, auth);
    const rows = await this.prisma.branch.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } });
    return { data: rows.map((b) => ({ ...b, current: b.id === mine })) };
  }

  @Get("transfers")
  async transfers(@CurrentUser() auth: AuthContext) {
    const branchId = await branchFor(this.prisma, auth);
    const rows = await this.prisma.stockTransfer.findMany({
      where: { OR: [{ fromBranchId: branchId }, { toBranchId: branchId }] },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { fromBranch: { select: { id: true, name: true } }, toBranch: { select: { id: true, name: true } }, items: { include: { inventoryItem: { select: { name: true, unit: true } } } } },
    });
    return { data: rows.map((t) => this.presentTransfer(t)) };
  }

  private presentTransfer(t: Prisma.StockTransferGetPayload<{ include: { fromBranch: { select: { id: true; name: true } }; toBranch: { select: { id: true; name: true } }; items: { include: { inventoryItem: { select: { name: true; unit: true } } } } } }>) {
    return {
      id: t.id,
      transferNumber: t.transferNumber,
      status: t.status,
      from: t.fromBranch,
      to: t.toBranch,
      notes: t.notes,
      dispatchedAt: t.dispatchedAt,
      receivedAt: t.receivedAt,
      createdAt: t.createdAt,
      items: t.items.map((i) => ({ inventoryItemId: i.inventoryItemId, name: i.inventoryItem.name, unitLabel: UNIT_LABEL[i.inventoryItem.unit] ?? i.inventoryItem.unit, quantity: qty(i.quantity), receivedQuantity: i.receivedQuantity ? qty(i.receivedQuantity) : null })),
    };
  }

  private loadTransfer(id: string) {
    return this.prisma.stockTransfer.findUnique({ where: { id }, include: { fromBranch: { select: { id: true, name: true } }, toBranch: { select: { id: true, name: true } }, items: { include: { inventoryItem: { select: { name: true, unit: true } } } } } });
  }

  @Post("transfers")
  @RequirePermissions(PERMISSIONS.INVENTORY_TRANSFER)
  @ApiZodBody(transferSchema)
  async createTransfer(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(transferSchema)) b: z.infer<typeof transferSchema>) {
    const fromBranchId = await branchFor(this.prisma, auth);
    if (b.toBranchId === fromBranchId) throw AppException.validation([{ path: "toBranchId", message: "Choose a different branch" }]);
    const to = await this.prisma.branch.findFirst({ where: { id: b.toBranchId, deletedAt: null, isActive: true } });
    if (!to) throw AppException.validation([{ path: "toBranchId", message: "Branch not found" }]);
    if (new Set(b.items.map((i) => i.inventoryItemId)).size !== b.items.length) throw AppException.validation([{ path: "items", message: "Each item can appear once" }]);
    const t = await this.prisma.$transaction(async (tx) => {
      const transferNumber = await this.docs.next(tx, fromBranchId, "STOCK_TRANSFER");
      return tx.stockTransfer.create({ data: { transferNumber, fromBranchId, toBranchId: to.id, notes: b.notes ?? null, createdById: auth.userId, items: { create: b.items.map((i) => ({ inventoryItemId: i.inventoryItemId, quantity: D(i.quantity) })) } } });
    });
    return { data: this.presentTransfer((await this.loadTransfer(t.id))!) };
  }

  /** Send: stock leaves this branch now (oldest first). */
  @Post("transfers/:id/dispatch")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.INVENTORY_TRANSFER)
  async dispatch(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const t = await this.loadTransfer(id);
    if (!t) throw AppException.notFound("Transfer");
    if (t.status !== "DRAFT") throw AppException.conflict("TRANSFER_STATE", "Only a draft transfer can be sent");
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.stockTransfer.updateMany({ where: { id, status: "DRAFT" }, data: { status: "IN_TRANSIT", dispatchedAt: new Date() } });
      if (n.count !== 1) throw AppException.conflict("TRANSFER_STATE", "This transfer was just changed");
      for (const i of t.items) {
        await this.stock.remove(tx, { branchId: t.fromBranchId, inventoryItemId: i.inventoryItemId, quantity: i.quantity, type: "TRANSFER_OUT", referenceType: "STOCK_TRANSFER_ITEM", referenceId: i.id, keyBase: `TRF_OUT:${i.id}`, reason: `To ${t.toBranch.name} (${t.transferNumber})`, performedById: auth.userId });
      }
    });
    return { data: this.presentTransfer((await this.loadTransfer(id))!) };
  }

  /** Receive at the other branch; anything short stays recorded against the transfer. */
  @Post("transfers/:id/receive")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.INVENTORY_TRANSFER)
  @ApiZodBody(receiveTransferSchema)
  async receive(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(receiveTransferSchema)) b: z.infer<typeof receiveTransferSchema>) {
    const t = await this.loadTransfer(id);
    if (!t) throw AppException.notFound("Transfer");
    if (t.status !== "IN_TRANSIT") throw AppException.conflict("TRANSFER_STATE", "Only a transfer on its way can be received");
    if (auth.branchId && auth.branchId !== t.toBranchId) throw AppException.forbidden("Only the receiving branch can receive this transfer");
    const got = new Map(b.items.map((i) => [i.inventoryItemId, D(i.receivedQuantity)]));
    for (const i of t.items) {
      const r = got.get(i.inventoryItemId);
      if (!r) throw AppException.validation([{ path: `items.${i.inventoryItemId}`, message: `Enter how much ${i.inventoryItem.name} arrived` }]);
      if (r.gt(i.quantity)) throw AppException.validation([{ path: `items.${i.inventoryItemId}`, message: `More than the ${qty(i.quantity)} sent` }]);
    }
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.stockTransfer.updateMany({ where: { id, status: "IN_TRANSIT" }, data: { status: "RECEIVED", receivedAt: new Date() } });
      if (n.count !== 1) throw AppException.conflict("TRANSFER_STATE", "This transfer was just changed");
      for (const i of t.items) {
        const r = got.get(i.inventoryItemId)!;
        await tx.stockTransferItem.update({ where: { id: i.id }, data: { receivedQuantity: r } });
        if (r.lte(0)) continue;
        // Keep the earliest expiry of what was sent so first-expiry-first-out still holds at the other end.
        const sent = await tx.stockMovement.findMany({ where: { referenceType: "STOCK_TRANSFER_ITEM", referenceId: i.id, quantity: { lt: 0 } }, include: { batch: true } });
        const expiries = sent.map((m) => m.batch?.expiresAt).filter((d): d is Date => !!d);
        const cost = sent.reduce((s, m) => s.plus(m.quantity.abs().times(m.unitCost ?? 0)), ZERO);
        const sentQty = sent.reduce((s, m) => s.plus(m.quantity.abs()), ZERO);
        await this.stock.add(tx, {
          branchId: t.toBranchId,
          inventoryItemId: i.inventoryItemId,
          quantity: r,
          type: "TRANSFER_IN",
          referenceType: "STOCK_TRANSFER_ITEM",
          referenceId: i.id,
          idempotencyKey: `TRF_IN:${i.id}`,
          unitCost: sentQty.gt(0) && cost.gt(0) ? cost.dividedBy(sentQty).toDecimalPlaces(4) : null,
          reason: `From ${t.fromBranch.name} (${t.transferNumber})`,
          performedById: auth.userId,
          batch: expiries.length ? { batchNumber: `${t.transferNumber.split("/").pop()}-${i.inventoryItemId.slice(-4)}`, expiresAt: new Date(Math.min(...expiries.map((d) => d.getTime()))) } : null,
        });
      }
    });
    return { data: this.presentTransfer((await this.loadTransfer(id))!) };
  }

  @Post("transfers/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.INVENTORY_TRANSFER)
  async cancelTransfer(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const t = await this.loadTransfer(id);
    if (!t) throw AppException.notFound("Transfer");
    if (t.status !== "DRAFT" && t.status !== "IN_TRANSIT") throw AppException.conflict("TRANSFER_STATE", "This transfer can't be cancelled");
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.stockTransfer.updateMany({ where: { id, status: t.status }, data: { status: "CANCELLED" } });
      if (n.count !== 1) throw AppException.conflict("TRANSFER_STATE", "This transfer was just changed");
      // Stock already sent goes back where it came from.
      for (const i of t.items) await this.stock.reverse(tx, "STOCK_TRANSFER_ITEM", i.id, "TRANSFER_IN", "TRF_BACK", auth.userId, `Transfer ${t.transferNumber} cancelled`);
    });
    return { data: this.presentTransfer((await this.loadTransfer(id))!) };
  }
}
