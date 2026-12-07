import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { completeProductionSchema, productionOrderSchema, productionQuerySchema, qualityCheckSchema, recipeSchema } from "@erp/validation";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireAnyPermission, RequirePermissions, UserTypes } from "../common/decorators";
import { DocumentNumberService } from "../common/document-number.service";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { istDate } from "../commerce/time";
import { branchFor, istDayStart } from "../inventory/branch";
import { qty, StockService, UNIT_LABEL } from "../inventory/stock.service";

type Tx = Prisma.TransactionClient;
const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const ZERO = D(0);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

const recipeInclude = { product: { select: { id: true, name: true } }, productVariant: { select: { id: true, name: true, sellingPrice: true } }, ingredients: { include: { ingredient: { include: { inventoryItem: true } } } } } satisfies Prisma.ProductRecipeInclude;
const orderInclude = {
  assignedTo: { select: { user: { select: { fullName: true } } } },
  items: {
    include: {
      productVariant: { select: { id: true, name: true, trackStock: true, product: { select: { id: true, name: true } }, inventoryItem: { select: { id: true, shelfLifeHours: true } } } },
      recipe: { include: { ingredients: { include: { ingredient: { include: { inventoryItem: true } } } } } },
      batches: { include: { stockBatch: { select: { id: true, expiresAt: true, quantityRemaining: true, isQuarantined: true } } } },
      ingredientUsage: { include: { inventoryItem: { select: { name: true, unit: true } } } },
      wastage: true,
      orderItem: { select: { id: true, order: { select: { id: true, orderNumber: true, scheduledFor: true } } } },
    },
  },
} satisfies Prisma.ProductionOrderInclude;
type OrderRow = Prisma.ProductionOrderGetPayload<{ include: typeof orderInclude }>;
type RecipeRow = NonNullable<OrderRow["items"][number]["recipe"]>;

/** Standard ingredient need for making `made` units with a recipe: quantity per yield, scaled, plus the expected process loss. */
function standardUse(recipe: RecipeRow, made: Prisma.Decimal) {
  return recipe.ingredients.map((ri) => ({
    inventoryItemId: ri.ingredient.inventoryItemId,
    item: ri.ingredient.inventoryItem,
    quantity: ri.quantity
      .times(made)
      .dividedBy(recipe.yieldQuantity)
      .times(D(1).plus(ri.wastagePercent.dividedBy(100)))
      .toDecimalPlaces(3),
  }));
}

/** Recipes (with cost per piece) and production orders: plan, start, record what was made and used, quality check. */
@ApiTags("production")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.PRODUCTION_VIEW)
@Controller("production")
export class ProductionController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- recipes

  private presentRecipe(r: Prisma.ProductRecipeGetPayload<{ include: typeof recipeInclude }>) {
    let batchCost = ZERO;
    let costKnown = true;
    const ingredients = r.ingredients.map((ri) => {
      const item = ri.ingredient.inventoryItem;
      const cost = item.averageCost ?? item.lastPurchasePrice;
      const used = ri.quantity.times(D(1).plus(ri.wastagePercent.dividedBy(100)));
      if (cost) batchCost = batchCost.plus(used.times(cost));
      else costKnown = false;
      return { inventoryItemId: item.id, name: item.name, unitLabel: UNIT_LABEL[item.unit] ?? item.unit, quantity: qty(ri.quantity), wastagePercent: Number(ri.wastagePercent), notes: ri.notes, unitCost: cost ? cost.toFixed(4) : null, lineCost: cost ? used.times(cost).toFixed(2) : null };
    });
    const perUnit = batchCost.dividedBy(r.yieldQuantity);
    const price = r.productVariant?.sellingPrice ?? null;
    return {
      id: r.id,
      product: r.product,
      variant: r.productVariant ? { id: r.productVariant.id, name: r.productVariant.name, price: r.productVariant.sellingPrice.toFixed(2) } : null,
      name: r.name,
      version: r.version,
      isActive: r.isActive,
      yieldQuantity: qty(r.yieldQuantity),
      yieldUnit: r.yieldUnit,
      instructions: r.instructions,
      approvedAt: r.approvedAt,
      ingredients,
      cost: { batch: batchCost.toFixed(2), perUnit: perUnit.toFixed(2), complete: costKnown, marginPercent: price && price.gt(0) && costKnown ? Number(price.minus(perUnit).dividedBy(price).times(100).toFixed(1)) : null },
      updatedAt: r.updatedAt,
    };
  }

  /** Products and sizes for the recipe and production pickers, with whether each already has a recipe. */
  @Get("products")
  async products(@Query("q") q?: string) {
    const rows = await this.prisma.product.findMany({
      where: { deletedAt: null, ...(q?.trim() ? { name: { contains: q.trim(), mode: "insensitive" } } : {}) },
      select: { id: true, name: true, catalogType: true, variants: { where: { deletedAt: null }, select: { id: true, name: true, sellingPrice: true, trackStock: true }, orderBy: { displayOrder: "asc" } }, recipes: { where: { isActive: true }, select: { id: true, productVariantId: true } } },
      orderBy: { name: "asc" },
      take: 300,
    });
    return {
      data: rows.map((p) => ({
        id: p.id,
        name: p.name,
        catalogType: p.catalogType,
        variants: p.variants.map((v) => ({ id: v.id, name: v.name, price: v.sellingPrice.toFixed(2), trackStock: v.trackStock, recipeId: p.recipes.find((r) => r.productVariantId === v.id)?.id ?? p.recipes.find((r) => !r.productVariantId)?.id ?? null })),
      })),
    };
  }

  @Get("recipes")
  async recipes(@Query("productId") productId?: string, @Query("all") all?: string) {
    const rows = await this.prisma.productRecipe.findMany({ where: { ...(productId ? { productId } : {}), ...(all === "true" ? {} : { isActive: true }) }, include: recipeInclude, orderBy: [{ product: { name: "asc" } }, { version: "desc" }] });
    return { data: rows.map((r) => this.presentRecipe(r)) };
  }

  @Get("recipes/:id")
  async recipe(@Param("id", ParseUUIDPipe) id: string) {
    const r = await this.prisma.productRecipe.findUnique({ where: { id }, include: recipeInclude });
    if (!r) throw AppException.notFound("Recipe");
    const history = await this.prisma.productRecipe.findMany({ where: { productId: r.productId, productVariantId: r.productVariantId }, orderBy: { version: "desc" }, select: { id: true, version: true, isActive: true, createdAt: true } });
    return { data: { ...this.presentRecipe(r), history } };
  }

  /** Save a recipe. If the product (size) already has one, this becomes the next version and the old one is retired. */
  @Post("recipes")
  @RequirePermissions(PERMISSIONS.RECIPES_MANAGE)
  @ApiZodBody(recipeSchema)
  async saveRecipe(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(recipeSchema)) b: z.infer<typeof recipeSchema>) {
    const product = await this.prisma.product.findFirst({ where: { id: b.productId, deletedAt: null }, include: { variants: { where: { deletedAt: null }, select: { id: true } } } });
    if (!product) throw AppException.validation([{ path: "productId", message: "Product not found" }]);
    const variantId = b.productVariantId ?? null;
    if (variantId && !product.variants.some((v) => v.id === variantId)) throw AppException.validation([{ path: "productVariantId", message: "That size isn't part of this product" }]);
    if (new Set(b.ingredients.map((i) => i.inventoryItemId)).size !== b.ingredients.length) throw AppException.validation([{ path: "ingredients", message: "Each ingredient can appear once" }]);
    const items = await this.prisma.inventoryItem.findMany({ where: { id: { in: b.ingredients.map((i) => i.inventoryItemId) }, deletedAt: null }, include: { ingredient: true } });
    for (const [n, i] of b.ingredients.entries()) {
      const it = items.find((x) => x.id === i.inventoryItemId);
      if (!it || it.kind === "FINISHED_PRODUCT") throw AppException.validation([{ path: `ingredients.${n}.inventoryItemId`, message: "Choose a raw material or packaging item" }]);
    }
    const r = await this.prisma.$transaction(async (tx) => {
      // Packaging items get their ingredient record on first use in a recipe.
      for (const it of items) if (!it.ingredient) await tx.ingredient.create({ data: { inventoryItemId: it.id, category: it.kind === "PACKAGING" ? "Packaging" : null } });
      const ings = await tx.ingredient.findMany({ where: { inventoryItemId: { in: items.map((i) => i.id) } } });
      const last = await tx.productRecipe.findFirst({ where: { productId: product.id, productVariantId: variantId }, orderBy: { version: "desc" } });
      await tx.productRecipe.updateMany({ where: { productId: product.id, productVariantId: variantId, isActive: true }, data: { isActive: false } });
      return tx.productRecipe.create({
        data: {
          productId: product.id,
          productVariantId: variantId,
          name: b.name,
          version: (last?.version ?? 0) + 1,
          yieldQuantity: D(b.yieldQuantity),
          yieldUnit: b.yieldUnit,
          instructions: b.instructions ?? null,
          approvedById: auth.userId,
          approvedAt: new Date(),
          ingredients: { create: b.ingredients.map((i) => ({ ingredientId: ings.find((g) => g.inventoryItemId === i.inventoryItemId)!.id, quantity: D(i.quantity), wastagePercent: D(i.wastagePercent), notes: i.notes ?? null })) },
        },
      });
    });
    await this.audit.log({ actorId: auth.userId, action: "recipe.save", entityType: "product_recipe", entityId: r.id, after: { productId: product.id, version: r.version } });
    return this.recipe(r.id);
  }

  private async activeRecipe(client: Tx | PrismaService, productId: string, variantId: string) {
    return (await client.productRecipe.findFirst({ where: { productId, productVariantId: variantId, isActive: true } })) ?? client.productRecipe.findFirst({ where: { productId, productVariantId: null, isActive: true } });
  }

  // ------------------------------------------------------- production orders

  private async presentOrder(o: OrderRow, branchId: string) {
    // What the plan needs from stores, against what is usable now.
    const need = new Map<string, { name: string; unitLabel: string; quantity: Prisma.Decimal }>();
    if (o.status === "PLANNED" || o.status === "IN_PROGRESS")
      for (const it of o.items)
        if (it.recipe)
          for (const u of standardUse(it.recipe, it.plannedQuantity)) {
            const cur = need.get(u.inventoryItemId);
            need.set(u.inventoryItemId, { name: u.item.name, unitLabel: UNIT_LABEL[u.item.unit] ?? u.item.unit, quantity: (cur?.quantity ?? ZERO).plus(u.quantity) });
          }
    const have = await this.stock.available(this.prisma, branchId, [...need.keys()]);
    return {
      id: o.id,
      productionNumber: o.productionNumber,
      scheduledDate: ymd(o.scheduledDate),
      priority: o.priority,
      status: o.status,
      notes: o.notes,
      assignedTo: o.assignedTo?.user.fullName ?? null,
      startedAt: o.startedAt,
      completedAt: o.completedAt,
      qualityCheckedAt: o.qualityCheckedAt,
      items: o.items.map((it) => {
        const madeCost = it.batches.reduce((s, b) => s.plus(b.unitCost ? b.unitCost.times(b.quantity) : 0), ZERO);
        return {
          id: it.id,
          product: it.productVariant.product,
          variant: { id: it.productVariant.id, name: it.productVariant.name, trackStock: it.productVariant.trackStock },
          recipe: it.recipe ? { id: it.recipe.id, name: it.recipe.name, version: it.recipe.version, yieldQuantity: qty(it.recipe.yieldQuantity) } : null,
          plannedQuantity: qty(it.plannedQuantity),
          producedQuantity: qty(it.producedQuantity),
          rejectedQuantity: qty(it.rejectedQuantity),
          notes: it.notes,
          forOrder: it.orderItem ? { id: it.orderItem.order.id, orderNumber: it.orderItem.order.orderNumber, scheduledFor: it.orderItem.order.scheduledFor } : null,
          batches: it.batches.map((b) => ({ id: b.id, batchNumber: b.batchNumber, quantity: qty(b.quantity), unitCost: b.unitCost?.toFixed(4) ?? null, expiresAt: b.expiresAt, qualityPassed: b.qualityPassed })),
          unitCost: it.producedQuantity.gt(0) && madeCost.gt(0) ? madeCost.dividedBy(it.producedQuantity).toFixed(2) : null,
          usage: it.ingredientUsage.map((u) => ({ inventoryItemId: u.inventoryItemId, name: u.inventoryItem.name, unitLabel: UNIT_LABEL[u.inventoryItem.unit] ?? u.inventoryItem.unit, standard: qty(u.standardQuantity), actual: qty(u.actualQuantity), variance: qty(u.actualQuantity.minus(u.standardQuantity)) })),
        };
      }),
      requirements: [...need.entries()].map(([id, n]) => {
        const a = have.get(id) ?? ZERO;
        return { inventoryItemId: id, name: n.name, unitLabel: n.unitLabel, needed: qty(n.quantity), available: qty(a), short: n.quantity.gt(a) ? qty(n.quantity.minus(a)) : null };
      }),
      createdAt: o.createdAt,
    };
  }

  private async load(id: string) {
    const o = await this.prisma.productionOrder.findUnique({ where: { id }, include: orderInclude });
    if (!o) throw AppException.notFound("Production order");
    return o;
  }

  @Get("orders")
  @ApiZodQuery(productionQuerySchema)
  async orders(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(productionQuerySchema)) q: z.infer<typeof productionQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.ProductionOrderWhereInput = {
      branchId,
      ...(q.date ? { scheduledDate: day(q.date) } : {}),
      ...(q.status === "OPEN" ? { status: { in: ["PLANNED", "IN_PROGRESS"] } } : q.status ? { status: q.status as Prisma.ProductionOrderWhereInput["status"] } : {}),
      ...(q.q ? { productionNumber: { contains: q.q, mode: "insensitive" } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([this.prisma.productionOrder.findMany({ where, include: orderInclude, orderBy: [{ scheduledDate: "desc" }, { priority: "desc" }, { createdAt: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.productionOrder.count({ where })]);
    return { data: await Promise.all(rows.map((o) => this.presentOrder(o, branchId))), meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Get("orders/:id")
  async order(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const o = await this.load(id);
    return { data: await this.presentOrder(o, o.branchId ?? (await branchFor(this.prisma, auth))) };
  }

  @Post("orders")
  @RequirePermissions(PERMISSIONS.PRODUCTION_MANAGE)
  @ApiZodBody(productionOrderSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(productionOrderSchema)) b: z.infer<typeof productionOrderSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    if (b.scheduledDate < istDate()) throw AppException.validation([{ path: "scheduledDate", message: "Choose today or a later date" }]);
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: b.items.map((i) => i.variantId) }, deletedAt: null, product: { deletedAt: null } }, select: { id: true, productId: true } });
    const lines: Prisma.ProductionOrderItemCreateWithoutProductionOrderInput[] = [];
    for (const [n, i] of b.items.entries()) {
      const v = variants.find((x) => x.id === i.variantId);
      if (!v) throw AppException.validation([{ path: `items.${n}.variantId`, message: "Product not found" }]);
      if (i.orderItemId) {
        const oi = await this.prisma.orderItem.findUnique({ where: { id: i.orderItemId }, include: { order: { select: { status: true } } } });
        if (!oi || oi.productVariantId !== v.id) throw AppException.validation([{ path: `items.${n}.orderItemId`, message: "That customer order line is for a different product" }]);
        if (oi.order.status === "CANCELLED") throw AppException.validation([{ path: `items.${n}.orderItemId`, message: "That order was cancelled" }]);
      }
      const recipe = await this.activeRecipe(this.prisma, v.productId, v.id);
      lines.push({ productVariant: { connect: { id: v.id } }, ...(recipe ? { recipe: { connect: { id: recipe.id } } } : {}), ...(i.orderItemId ? { orderItem: { connect: { id: i.orderItemId } } } : {}), plannedQuantity: D(i.plannedQuantity), notes: i.notes ?? null });
    }
    const o = await this.prisma.$transaction(async (tx) => {
      const productionNumber = await this.docs.next(tx, branchId, "PRODUCTION_ORDER");
      return tx.productionOrder.create({ data: { productionNumber, branchId, scheduledDate: day(b.scheduledDate), priority: b.priority, notes: b.notes ?? null, createdById: auth.userId, items: { create: lines } } });
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "production.create", entityType: "production_order", entityId: o.id });
    return this.order(auth, o.id);
  }

  @Post("orders/:id/start")
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermission(PERMISSIONS.PRODUCTION_RECORD_USAGE, PERMISSIONS.PRODUCTION_MANAGE)
  async start(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const o = await this.load(id);
    const me = await this.prisma.staffProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
    const n = await this.prisma.productionOrder.updateMany({ where: { id, status: "PLANNED" }, data: { status: "IN_PROGRESS", startedAt: new Date(), ...(me && !o.assignedToId ? { assignedToId: me.id } : {}) } });
    if (n.count !== 1) throw AppException.conflict("PRODUCTION_STATE", "Only a planned batch can be started");
    return this.order(auth, id);
  }

  /**
   * Record what was made. In one transaction: ingredients come out of stores (first expiry first), the good output goes into
   * stock as a dated batch with its real cost, and rejects are booked as wastage.
   */
  @Post("orders/:id/complete")
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermission(PERMISSIONS.PRODUCTION_RECORD_USAGE, PERMISSIONS.PRODUCTION_MANAGE)
  @ApiZodBody(completeProductionSchema)
  async complete(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(completeProductionSchema)) b: z.infer<typeof completeProductionSchema>) {
    const o = await this.load(id);
    if (o.status !== "IN_PROGRESS" && o.status !== "PLANNED") throw AppException.conflict("PRODUCTION_STATE", "This batch is already finished or cancelled");
    const given = new Map(b.items.map((i) => [i.itemId, i]));
    for (const it of o.items) {
      const g = given.get(it.id);
      if (!g) throw AppException.validation([{ path: `items.${it.id}`, message: `Enter how many ${it.productVariant.product.name} were made` }]);
      if (D(g.producedQuantity).plus(g.rejectedQuantity).lte(0)) throw AppException.validation([{ path: `items.${it.id}`, message: "Enter what was made or rejected" }]);
    }
    if (b.items.some((i) => !o.items.some((it) => it.id === i.itemId))) throw AppException.validation([{ path: "items", message: "An item isn't part of this production order" }]);

    await this.prisma.$transaction(async (tx) => {
      const n = await tx.productionOrder.updateMany({ where: { id, status: { in: ["PLANNED", "IN_PROGRESS"] } }, data: { status: "COMPLETED", completedAt: new Date(), startedAt: o.startedAt ?? new Date(), ...(b.notes ? { notes: [o.notes, b.notes].filter(Boolean).join("\n") } : {}) } });
      if (n.count !== 1) throw AppException.conflict("PRODUCTION_STATE", "This batch was just finished by someone else");
      let seq = 0;
      for (const it of o.items) {
        const g = given.get(it.id)!;
        const produced = D(g.producedQuantity);
        const rejected = D(g.rejectedQuantity);
        const made = produced.plus(rejected);

        // 1. Ingredients used.
        const standard = it.recipe ? standardUse(it.recipe, made) : [];
        const actual = new Map((g.usage ?? []).map((u) => [u.inventoryItemId, D(u.actualQuantity)]));
        const ids = new Set([...standard.map((s) => s.inventoryItemId), ...actual.keys()]);
        let cost = ZERO;
        for (const itemId of ids) {
          const std = standard.find((s) => s.inventoryItemId === itemId)?.quantity ?? ZERO;
          const use = actual.get(itemId) ?? std;
          await tx.productionIngredientUsage.create({ data: { productionOrderItemId: it.id, inventoryItemId: itemId, standardQuantity: std, actualQuantity: use, recordedById: auth.userId } });
          if (use.lte(0)) continue;
          const parts = await this.stock.remove(tx, { branchId: o.branchId, inventoryItemId: itemId, quantity: use, type: "PRODUCTION_CONSUMPTION", referenceType: "PRODUCTION_ORDER_ITEM", referenceId: it.id, keyBase: `PROD_USE:${it.id}:${itemId}`, reason: o.productionNumber, performedById: auth.userId });
          const avg = (await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId }, select: { averageCost: true } })).averageCost;
          cost = cost.plus(parts.reduce((s, p) => s.plus(p.quantity.times(p.unitCost ?? avg ?? 0)), ZERO));
        }
        const unitCost = made.gt(0) && cost.gt(0) ? cost.dividedBy(made).toDecimalPlaces(4) : null;

        // 2. Good output into stock.
        await tx.productionOrderItem.update({ where: { id: it.id }, data: { producedQuantity: produced, rejectedQuantity: rejected } });
        if (produced.gt(0)) {
          seq++;
          const shelf = it.productVariant.inventoryItem?.shelfLifeHours ?? null;
          const now = new Date();
          const pb = await tx.productionBatch.create({ data: { productionOrderItemId: it.id, batchNumber: `${o.productionNumber.replace(/\//g, "-")}-${seq}`.slice(0, 32), quantity: produced, manufacturedAt: now, expiresAt: shelf ? new Date(now.getTime() + shelf * 3_600_000) : null, unitCost } });
          if (it.productVariant.trackStock) {
            await this.stock.syncFinishedItems(tx);
            const fg = await tx.inventoryItem.findUniqueOrThrow({ where: { productVariantId: it.productVariant.id } });
            await this.stock.add(tx, { branchId: o.branchId, inventoryItemId: fg.id, quantity: produced, type: "PRODUCTION_OUTPUT", referenceType: "PRODUCTION_BATCH", referenceId: pb.id, idempotencyKey: `PROD_OUT:${pb.id}`, unitCost, reason: o.productionNumber, performedById: auth.userId, batch: { batchNumber: pb.batchNumber, manufacturedAt: now, expiresAt: pb.expiresAt, productionBatchId: pb.id } });
          }
        }
        // 3. Rejects are wastage (their ingredients are already counted above).
        if (rejected.gt(0)) {
          const fg = it.productVariant.inventoryItem ?? (await tx.inventoryItem.findUnique({ where: { productVariantId: it.productVariant.id } }));
          if (fg) await tx.productionWastage.create({ data: { productionOrderItemId: it.id, inventoryItemId: fg.id, quantity: rejected, reason: "QUALITY_REJECTED", notes: `Rejected in ${o.productionNumber}`, costAmount: unitCost ? unitCost.times(rejected).toDecimalPlaces(2) : null, recordedById: auth.userId } });
        }
      }
    });
    await this.audit.log({ actorId: auth.userId, branchId: o.branchId, action: "production.complete", entityType: "production_order", entityId: id, after: b });
    return this.order(auth, id);
  }

  /** Pass: ready for sale. Fail: the batch is quarantined and written off. */
  @Post("orders/:id/quality-check")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTION_QUALITY_CHECK)
  @ApiZodBody(qualityCheckSchema)
  async qualityCheck(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(qualityCheckSchema)) b: z.infer<typeof qualityCheckSchema>) {
    const o = await this.load(id);
    if (o.status !== "COMPLETED") throw AppException.conflict("PRODUCTION_STATE", "Quality check comes after the batch is finished");
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.productionOrder.updateMany({ where: { id, status: "COMPLETED" }, data: { status: b.passed ? "READY_FOR_SALE" : "QUALITY_CHECKED", qualityCheckedById: auth.userId, qualityCheckedAt: new Date(), ...(b.notes ? { notes: [o.notes, `QC: ${b.notes}`].filter(Boolean).join("\n") } : {}) } });
      if (n.count !== 1) throw AppException.conflict("PRODUCTION_STATE", "This batch was just checked");
      for (const it of o.items)
        for (const pb of it.batches) {
          await tx.productionBatch.update({ where: { id: pb.id }, data: { qualityPassed: b.passed } });
          if (b.passed || !pb.stockBatch) continue;
          await tx.stockBatch.update({ where: { id: pb.stockBatch.id }, data: { isQuarantined: true } });
          const left = (await tx.stockBatch.findUniqueOrThrow({ where: { id: pb.stockBatch.id } })).quantityRemaining;
          if (left.lte(0)) continue;
          const fgId = (await tx.stockBatch.findUniqueOrThrow({ where: { id: pb.stockBatch.id } })).inventoryItemId;
          const w = await tx.productionWastage.create({ data: { productionOrderItemId: it.id, inventoryItemId: fgId, quantity: left, reason: "QUALITY_REJECTED", notes: b.notes ?? `Failed quality check (${o.productionNumber})`, costAmount: pb.unitCost ? pb.unitCost.times(left).toDecimalPlaces(2) : null, recordedById: auth.userId } });
          await this.stock.remove(tx, { branchId: o.branchId, inventoryItemId: fgId, quantity: left, type: "WASTAGE", referenceType: "WASTAGE", referenceId: w.id, keyBase: `QC_FAIL:${pb.id}`, reason: w.notes, performedById: auth.userId, batchId: pb.stockBatch.id, includeUnsellable: true });
        }
    });
    await this.audit.log({ actorId: auth.userId, branchId: o.branchId, action: "production.quality_check", entityType: "production_order", entityId: id, after: b });
    return this.order(auth, id);
  }

  @Post("orders/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PRODUCTION_MANAGE)
  async cancel(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const n = await this.prisma.productionOrder.updateMany({ where: { id, status: { in: ["PLANNED", "IN_PROGRESS"] } }, data: { status: "CANCELLED" } });
    if (n.count !== 1) throw AppException.conflict("PRODUCTION_STATE", "Only a planned or running batch can be cancelled");
    await this.audit.log({ actorId: auth.userId, action: "production.cancel", entityType: "production_order", entityId: id });
    return this.order(auth, id);
  }

  /** What to make on a day: customers' cakes due that day not yet planned, and shelf items below their reorder level. */
  @Get("plan")
  async plan(@CurrentUser() auth: AuthContext, @Query("date") date?: string) {
    const branchId = await branchFor(this.prisma, auth);
    const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : istDate();
    const from = istDayStart(d);
    const to = new Date(from.getTime() + 86_400_000);
    const orderLines = await this.prisma.orderItem.findMany({
      where: {
        catalogType: "BAKERY",
        productionItems: { none: { productionOrder: { status: { not: "CANCELLED" } } } },
        productVariant: { trackStock: false },
        order: { branchId, status: { in: ["PLACED", "CONFIRMED", "ACCEPTED", "PREPARING"] }, OR: [{ scheduledFor: { gte: from, lt: to } }, { scheduledFor: null, placedAt: { gte: from, lt: to } }] },
      },
      include: { order: { select: { id: true, orderNumber: true, scheduledFor: true, fulfillmentType: true } }, cakeCustomization: true },
      orderBy: { order: { scheduledFor: "asc" } },
    });
    const finished = await this.prisma.inventoryItem.findMany({ where: { kind: "FINISHED_PRODUCT", isActive: true, deletedAt: null, reorderLevel: { gt: 0 }, productVariant: { trackStock: true, deletedAt: null } }, include: { productVariant: { select: { id: true, name: true, product: { select: { id: true, name: true } } } } } });
    const avail = await this.stock.available(this.prisma, branchId, finished.map((f) => f.id));
    return {
      data: {
        date: d,
        customerOrders: orderLines.map((l) => ({
          orderItemId: l.id,
          order: l.order,
          variantId: l.productVariantId,
          name: `${l.productName} (${l.variantName})`,
          quantity: l.quantity,
          cake: l.cakeCustomization ? { flavour: l.cakeCustomization.flavour, weightKg: l.cakeCustomization.weightKg.toString(), eggless: l.cakeCustomization.isEggless, message: l.cakeCustomization.messageOnCake } : null,
          notes: l.notes,
        })),
        restock: finished
          .map((f) => {
            const a = avail.get(f.id) ?? ZERO;
            const target = f.reorderQuantity ?? f.reorderLevel.times(2);
            return { variantId: f.productVariant!.id, name: `${f.productVariant!.product.name} (${f.productVariant!.name})`, available: qty(a), reorderLevel: qty(f.reorderLevel), suggested: qty(Prisma.Decimal.max(ZERO, target.minus(a)).ceil()), low: a.lte(f.reorderLevel) };
          })
          .filter((r) => r.low),
      },
    };
  }
}
