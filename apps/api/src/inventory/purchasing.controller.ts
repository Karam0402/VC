import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { goodsReceiptSchema, purchaseInvoiceSchema, purchaseOrderSchema, purchaseQuerySchema, supplierPaymentSchema, supplierSchema, updatePurchaseOrderSchema, updateSupplierSchema } from "@erp/validation";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { DocumentNumberService } from "../common/document-number.service";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { istDate } from "../commerce/time";
import { branchFor } from "./branch";
import { qty, StockService, UNIT_LABEL } from "./stock.service";

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const ZERO = D(0);
const m2 = (d: Prisma.Decimal) => d.toDecimalPlaces(2).toFixed(2);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const p2002 = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

const poInclude = { supplier: { select: { id: true, name: true } }, items: { include: { inventoryItem: { select: { name: true, unit: true, sku: true } } } }, goodsReceipts: { select: { id: true, grnNumber: true, receivedAt: true } } } satisfies Prisma.PurchaseOrderInclude;
const grnInclude = { supplier: { select: { id: true, name: true } }, purchaseOrder: { select: { id: true, poNumber: true } }, items: { include: { inventoryItem: { select: { name: true, unit: true } } } }, invoices: { select: { id: true, invoiceNumber: true } } } satisfies Prisma.GoodsReceiptInclude;
const invoiceInclude = { supplier: { select: { id: true, name: true } }, goodsReceipt: { select: { id: true, grnNumber: true } } } satisfies Prisma.PurchaseInvoiceInclude;

/** Suppliers, purchase orders, goods received (stock in), supplier bills and payments. */
@ApiTags("purchases")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.PURCHASES_VIEW)
@Controller("purchases")
export class PurchasingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------- suppliers

  private async balances(ids: string[]) {
    if (!ids.length) return new Map<string, { billed: Prisma.Decimal; paid: Prisma.Decimal }>();
    const [bills, pays] = await Promise.all([
      this.prisma.purchaseInvoice.groupBy({ by: ["supplierId"], where: { supplierId: { in: ids }, status: { not: "CANCELLED" } }, _sum: { totalAmount: true } }),
      this.prisma.supplierPayment.groupBy({ by: ["supplierId"], where: { supplierId: { in: ids } }, _sum: { amount: true } }),
    ]);
    return new Map(ids.map((id) => [id, { billed: bills.find((b) => b.supplierId === id)?._sum.totalAmount ?? ZERO, paid: pays.find((p) => p.supplierId === id)?._sum.amount ?? ZERO }]));
  }

  private presentSupplier(s: Prisma.SupplierGetPayload<object>, bal?: { billed: Prisma.Decimal; paid: Prisma.Decimal }) {
    const owed = s.openingBalance.plus(bal?.billed ?? 0).minus(bal?.paid ?? 0);
    return { id: s.id, name: s.name, contactPerson: s.contactPerson, phone: s.phone, email: s.email, gstin: s.gstin, address: s.address, paymentTermsDays: s.paymentTermsDays, openingBalance: m2(s.openingBalance), notes: s.notes, isActive: s.isActive, outstanding: m2(owed) };
  }

  @Get("suppliers")
  async suppliers(@Query("q") q?: string, @Query("active") active?: string) {
    const rows = await this.prisma.supplier.findMany({ where: { deletedAt: null, ...(active === "all" ? {} : { isActive: true }), ...(q?.trim() ? { OR: [{ name: { contains: q.trim(), mode: "insensitive" } }, { phone: { contains: q.trim() } }, { gstin: { contains: q.trim().toUpperCase() } }] } : {}) }, orderBy: { name: "asc" }, take: 200 });
    const bal = await this.balances(rows.map((r) => r.id));
    return { data: rows.map((s) => this.presentSupplier(s, bal.get(s.id))) };
  }

  @Get("suppliers/:id")
  async supplier(@Param("id", ParseUUIDPipe) id: string) {
    const s = await this.prisma.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!s) throw AppException.notFound("Supplier");
    const [bal, invoices, payments, orders] = await Promise.all([
      this.balances([id]),
      this.prisma.purchaseInvoice.findMany({ where: { supplierId: id }, orderBy: { invoiceDate: "desc" }, take: 50, include: invoiceInclude }),
      this.prisma.supplierPayment.findMany({ where: { supplierId: id }, orderBy: { paidAt: "desc" }, take: 50, include: { allocations: { include: { invoice: { select: { invoiceNumber: true } } } } } }),
      this.prisma.purchaseOrder.findMany({ where: { supplierId: id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, poNumber: true, status: true, grandTotal: true, orderDate: true } }),
    ]);
    return {
      data: {
        ...this.presentSupplier(s, bal.get(id)),
        invoices: invoices.map((i) => this.presentInvoice(i)),
        payments: payments.map((p) => this.presentPayment(p)),
        orders: orders.map((o) => ({ id: o.id, poNumber: o.poNumber, status: o.status, total: m2(o.grandTotal), orderDate: ymd(o.orderDate) })),
      },
    };
  }

  @Post("suppliers")
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  @ApiZodBody(supplierSchema)
  async createSupplier(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(supplierSchema)) b: z.infer<typeof supplierSchema>) {
    const s = await this.prisma.supplier.create({ data: { ...b, openingBalance: D(b.openingBalance) } });
    await this.audit.log({ actorId: auth.userId, action: "supplier.create", entityType: "supplier", entityId: s.id, after: { name: s.name } });
    return { data: this.presentSupplier(s) };
  }

  @Patch("suppliers/:id")
  @RequirePermissions(PERMISSIONS.SUPPLIERS_MANAGE)
  @ApiZodBody(updateSupplierSchema)
  async updateSupplier(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateSupplierSchema)) b: z.infer<typeof updateSupplierSchema>) {
    const s = await this.prisma.supplier.findFirst({ where: { id, deletedAt: null } });
    if (!s) throw AppException.notFound("Supplier");
    const u = await this.prisma.supplier.update({ where: { id }, data: { ...b, ...(b.openingBalance !== undefined ? { openingBalance: D(b.openingBalance) } : {}) } });
    await this.audit.log({ actorId: auth.userId, action: "supplier.update", entityType: "supplier", entityId: id, after: b });
    return { data: this.presentSupplier(u, (await this.balances([id])).get(id)) };
  }

  // -------------------------------------------------------- purchase orders

  private presentOrder(o: Prisma.PurchaseOrderGetPayload<{ include: typeof poInclude }>) {
    return {
      id: o.id,
      poNumber: o.poNumber,
      status: o.status,
      supplier: o.supplier,
      orderDate: ymd(o.orderDate),
      expectedDate: ymd(o.expectedDate),
      notes: o.notes,
      subtotal: m2(o.subtotal),
      taxTotal: m2(o.taxTotal),
      total: m2(o.grandTotal),
      items: o.items.map((i) => ({ id: i.id, inventoryItemId: i.inventoryItemId, name: i.inventoryItem.name, sku: i.inventoryItem.sku, unitLabel: UNIT_LABEL[i.inventoryItem.unit] ?? i.inventoryItem.unit, quantity: qty(i.quantity), receivedQuantity: qty(i.receivedQuantity), unitPrice: i.unitPrice.toFixed(4), taxRate: Number(i.taxRate), lineTotal: m2(i.lineTotal) })),
      receipts: o.goodsReceipts.map((g) => ({ id: g.id, grnNumber: g.grnNumber, receivedAt: g.receivedAt })),
      createdAt: o.createdAt,
    };
  }

  private lines(items: z.infer<typeof purchaseOrderSchema>["items"]) {
    if (new Set(items.map((i) => i.inventoryItemId)).size !== items.length) throw AppException.validation([{ path: "items", message: "Each item can appear once; change the quantity instead" }]);
    let subtotal = ZERO;
    let tax = ZERO;
    const rows = items.map((i) => {
      const base = D(i.quantity).times(i.unitPrice);
      const t = base.times(i.taxRate).dividedBy(100);
      subtotal = subtotal.plus(base);
      tax = tax.plus(t);
      return { inventoryItemId: i.inventoryItemId, quantity: D(i.quantity), unitPrice: D(i.unitPrice), taxRate: D(i.taxRate), lineTotal: base.plus(t).toDecimalPlaces(2) };
    });
    return { rows, subtotal: subtotal.toDecimalPlaces(2), tax: tax.toDecimalPlaces(2), total: subtotal.plus(tax).toDecimalPlaces(2) };
  }

  private async assertItems(ids: string[]) {
    const found = await this.prisma.inventoryItem.count({ where: { id: { in: ids }, deletedAt: null } });
    if (found !== new Set(ids).size) throw AppException.validation([{ path: "items", message: "One of the items no longer exists" }]);
  }

  @Get("orders")
  @ApiZodQuery(purchaseQuerySchema)
  async orders(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(purchaseQuerySchema)) q: z.infer<typeof purchaseQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.PurchaseOrderWhereInput = { branchId, ...(q.status ? { status: q.status as Prisma.PurchaseOrderWhereInput["status"] } : {}), ...(q.supplierId ? { supplierId: q.supplierId } : {}), ...(q.q ? { OR: [{ poNumber: { contains: q.q, mode: "insensitive" } }, { supplier: { name: { contains: q.q, mode: "insensitive" } } }] } : {}) };
    const [rows, total] = await this.prisma.$transaction([this.prisma.purchaseOrder.findMany({ where, include: poInclude, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.purchaseOrder.count({ where })]);
    return { data: rows.map((o) => this.presentOrder(o)), meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Get("orders/:id")
  async order(@Param("id", ParseUUIDPipe) id: string) {
    const o = await this.prisma.purchaseOrder.findUnique({ where: { id }, include: poInclude });
    if (!o) throw AppException.notFound("Purchase order");
    return { data: this.presentOrder(o) };
  }

  @Post("orders")
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  @ApiZodBody(purchaseOrderSchema)
  async createOrder(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(purchaseOrderSchema)) b: z.infer<typeof purchaseOrderSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const supplier = await this.prisma.supplier.findFirst({ where: { id: b.supplierId, deletedAt: null, isActive: true } });
    if (!supplier) throw AppException.validation([{ path: "supplierId", message: "Supplier not found" }]);
    await this.assertItems(b.items.map((i) => i.inventoryItemId));
    const l = this.lines(b.items);
    const o = await this.prisma.$transaction(async (tx) => {
      const poNumber = await this.docs.next(tx, branchId, "PURCHASE_ORDER");
      return tx.purchaseOrder.create({ data: { poNumber, branchId, supplierId: supplier.id, orderDate: day(istDate()), expectedDate: b.expectedDate ? day(b.expectedDate) : null, notes: b.notes ?? null, subtotal: l.subtotal, taxTotal: l.tax, grandTotal: l.total, createdById: auth.userId, items: { create: l.rows } } });
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "purchase_order.create", entityType: "purchase_order", entityId: o.id });
    return this.order(o.id);
  }

  @Patch("orders/:id")
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  @ApiZodBody(updatePurchaseOrderSchema)
  async updateOrder(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updatePurchaseOrderSchema)) b: z.infer<typeof updatePurchaseOrderSchema>) {
    const o = await this.prisma.purchaseOrder.findUnique({ where: { id } });
    if (!o) throw AppException.notFound("Purchase order");
    if (o.status !== "DRAFT") throw AppException.conflict("PO_LOCKED", "Only a draft purchase order can be changed");
    if (b.items) await this.assertItems(b.items.map((i) => i.inventoryItemId));
    const l = b.items ? this.lines(b.items) : null;
    await this.prisma.$transaction(async (tx) => {
      if (l) {
        await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });
        await tx.purchaseOrderItem.createMany({ data: l.rows.map((r) => ({ ...r, purchaseOrderId: id })) });
      }
      await tx.purchaseOrder.update({ where: { id }, data: { ...(b.expectedDate !== undefined ? { expectedDate: b.expectedDate ? day(b.expectedDate) : null } : {}), ...(b.notes !== undefined ? { notes: b.notes } : {}), ...(l ? { subtotal: l.subtotal, taxTotal: l.tax, grandTotal: l.total } : {}) } });
    });
    await this.audit.log({ actorId: auth.userId, action: "purchase_order.update", entityType: "purchase_order", entityId: id });
    return this.order(id);
  }

  @Post("orders/:id/send")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  async sendOrder(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const n = await this.prisma.purchaseOrder.updateMany({ where: { id, status: "DRAFT" }, data: { status: "SENT", approvedById: auth.userId } });
    if (n.count !== 1) throw AppException.conflict("PO_STATE", "Only a draft purchase order can be sent");
    await this.audit.log({ actorId: auth.userId, action: "purchase_order.send", entityType: "purchase_order", entityId: id });
    return this.order(id);
  }

  @Post("orders/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  async cancelOrder(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const n = await this.prisma.purchaseOrder.updateMany({ where: { id, status: { in: ["DRAFT", "SENT"] } }, data: { status: "CANCELLED" } });
    if (n.count !== 1) throw AppException.conflict("PO_STATE", "Goods have been received against this order, so it can't be cancelled");
    await this.audit.log({ actorId: auth.userId, action: "purchase_order.cancel", entityType: "purchase_order", entityId: id });
    return this.order(id);
  }

  // --------------------------------------------------------- goods received

  private presentReceipt(g: Prisma.GoodsReceiptGetPayload<{ include: typeof grnInclude }>) {
    const value = g.items.reduce((s, i) => s.plus(i.quantity.minus(i.rejectedQuantity).times(i.unitCost)), ZERO);
    return {
      id: g.id,
      grnNumber: g.grnNumber,
      supplier: g.supplier,
      purchaseOrder: g.purchaseOrder,
      receivedAt: g.receivedAt,
      notes: g.notes,
      value: m2(value),
      invoices: g.invoices,
      items: g.items.map((i) => ({ inventoryItemId: i.inventoryItemId, name: i.inventoryItem.name, unitLabel: UNIT_LABEL[i.inventoryItem.unit] ?? i.inventoryItem.unit, quantity: qty(i.quantity), rejectedQuantity: qty(i.rejectedQuantity), accepted: qty(i.quantity.minus(i.rejectedQuantity)), unitCost: i.unitCost.toFixed(4), batchNumber: i.batchNumber, expiresAt: ymd(i.expiresAt) })),
    };
  }

  @Get("receipts")
  @ApiZodQuery(purchaseQuerySchema)
  async receipts(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(purchaseQuerySchema)) q: z.infer<typeof purchaseQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.GoodsReceiptWhereInput = { branchId, ...(q.supplierId ? { supplierId: q.supplierId } : {}), ...(q.q ? { OR: [{ grnNumber: { contains: q.q, mode: "insensitive" } }, { supplier: { name: { contains: q.q, mode: "insensitive" } } }] } : {}) };
    const [rows, total] = await this.prisma.$transaction([this.prisma.goodsReceipt.findMany({ where, include: grnInclude, orderBy: { receivedAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.goodsReceipt.count({ where })]);
    return { data: rows.map((g) => this.presentReceipt(g)), meta: pageMeta(q.page, q.pageSize, total) };
  }

  /** Record goods that arrived: accepted quantity goes into stock (in a batch with its expiry), the PO is updated, and the item's cost follows. */
  @Post("receipts")
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  @ApiZodBody(goodsReceiptSchema)
  async receive(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(goodsReceiptSchema)) b: z.infer<typeof goodsReceiptSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const supplier = await this.prisma.supplier.findFirst({ where: { id: b.supplierId, deletedAt: null } });
    if (!supplier) throw AppException.validation([{ path: "supplierId", message: "Supplier not found" }]);
    if (new Set(b.items.map((i) => i.inventoryItemId)).size !== b.items.length) throw AppException.validation([{ path: "items", message: "Each item can appear once" }]);
    for (const [n, i] of b.items.entries()) {
      if (D(i.rejectedQuantity).gt(i.quantity)) throw AppException.validation([{ path: `items.${n}.rejectedQuantity`, message: "Can't reject more than arrived" }]);
      if (D(i.quantity).lte(0)) throw AppException.validation([{ path: `items.${n}.quantity`, message: "Must be more than 0" }]);
    }
    await this.assertItems(b.items.map((i) => i.inventoryItemId));

    const g = await this.prisma.$transaction(async (tx) => {
      let po: Prisma.PurchaseOrderGetPayload<{ include: { items: true } }> | null = null;
      if (b.purchaseOrderId) {
        await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${b.purchaseOrderId}::uuid FOR UPDATE`;
        po = await tx.purchaseOrder.findUnique({ where: { id: b.purchaseOrderId }, include: { items: true } });
        if (!po || po.branchId !== branchId) throw AppException.validation([{ path: "purchaseOrderId", message: "Purchase order not found" }]);
        if (po.supplierId !== supplier.id) throw AppException.validation([{ path: "purchaseOrderId", message: "This purchase order is for another supplier" }]);
        if (po.status !== "SENT" && po.status !== "PARTIALLY_RECEIVED") throw AppException.conflict("PO_STATE", po.status === "DRAFT" ? "Send the purchase order before receiving against it" : "This purchase order is closed");
        for (const [n, i] of b.items.entries()) {
          const line = po.items.find((x) => x.inventoryItemId === i.inventoryItemId);
          if (!line) throw AppException.validation([{ path: `items.${n}.inventoryItemId`, message: "This item isn't on the purchase order" }]);
          const accepted = D(i.quantity).minus(i.rejectedQuantity);
          if (accepted.gt(line.quantity.minus(line.receivedQuantity))) throw AppException.validation([{ path: `items.${n}.quantity`, message: `Only ${qty(line.quantity.minus(line.receivedQuantity))} still to receive on this order` }]);
        }
      }
      const grnNumber = await this.docs.next(tx, branchId, "GOODS_RECEIPT");
      const grn = await tx.goodsReceipt.create({
        data: {
          grnNumber,
          branchId,
          supplierId: supplier.id,
          purchaseOrderId: po?.id ?? null,
          receivedById: auth.userId,
          notes: b.notes ?? null,
          postedAt: new Date(),
          items: { create: b.items.map((i) => ({ inventoryItemId: i.inventoryItemId, quantity: D(i.quantity), rejectedQuantity: D(i.rejectedQuantity), unitCost: D(i.unitCost), batchNumber: i.batchNumber ?? null, manufacturedAt: i.manufacturedAt ? day(i.manufacturedAt) : null, expiresAt: i.expiresAt ? day(i.expiresAt) : null })) },
        },
        include: { items: { include: { inventoryItem: true } } },
      });
      for (const i of grn.items) {
        const accepted = i.quantity.minus(i.rejectedQuantity);
        if (accepted.lte(0)) continue;
        const batched = i.inventoryItem.isPerishable || !!i.batchNumber || !!i.expiresAt;
        await this.stock.add(tx, {
          branchId,
          inventoryItemId: i.inventoryItemId,
          quantity: accepted,
          type: "PURCHASE_RECEIPT",
          referenceType: "GOODS_RECEIPT_ITEM",
          referenceId: i.id,
          idempotencyKey: `GRN:${i.id}`,
          unitCost: i.unitCost,
          reason: `${grnNumber} from ${supplier.name}`,
          performedById: auth.userId,
          batch: batched ? { batchNumber: i.batchNumber ?? `${grnNumber.split("/").pop()}-${i.inventoryItemId.slice(-4)}`, manufacturedAt: i.manufacturedAt, expiresAt: i.expiresAt ? new Date(`${ymd(i.expiresAt)}T23:59:59+05:30`) : null, goodsReceiptItemId: i.id } : null,
        });
        if (po) await tx.purchaseOrderItem.updateMany({ where: { purchaseOrderId: po.id, inventoryItemId: i.inventoryItemId }, data: { receivedQuantity: { increment: accepted } } });
      }
      if (po) {
        const after = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: po.id } });
        await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: after.every((x) => x.receivedQuantity.gte(x.quantity)) ? "RECEIVED" : "PARTIALLY_RECEIVED" } });
      }
      return grn;
    });
    await this.audit.log({ actorId: auth.userId, branchId, action: "goods_receipt.post", entityType: "goods_receipt", entityId: g.id });
    return { data: this.presentReceipt((await this.prisma.goodsReceipt.findUniqueOrThrow({ where: { id: g.id }, include: grnInclude })))};
  }

  // ------------------------------------------------- invoices and payments

  private presentInvoice(i: Prisma.PurchaseInvoiceGetPayload<{ include: typeof invoiceInclude }>) {
    const due = i.totalAmount.minus(i.amountPaid);
    return { id: i.id, supplier: i.supplier, goodsReceipt: i.goodsReceipt, invoiceNumber: i.invoiceNumber, invoiceDate: ymd(i.invoiceDate), dueDate: ymd(i.dueDate), taxableAmount: m2(i.taxableAmount), taxAmount: m2(i.taxAmount), total: m2(i.totalAmount), paid: m2(i.amountPaid), due: m2(due), status: i.status, overdue: i.status !== "PAID" && i.status !== "CANCELLED" && !!i.dueDate && ymd(i.dueDate)! < istDate(), documentUrl: i.documentUrl };
  }

  private presentPayment(p: Prisma.SupplierPaymentGetPayload<{ include: { allocations: { include: { invoice: { select: { invoiceNumber: true } } } } } }>) {
    const allocated = p.allocations.reduce((s, a) => s.plus(a.amount), ZERO);
    return { id: p.id, supplierId: p.supplierId, amount: m2(p.amount), method: p.method, reference: p.reference, paidAt: ymd(p.paidAt), notes: p.notes, unallocated: m2(p.amount.minus(allocated)), allocations: p.allocations.map((a) => ({ invoiceId: a.invoiceId, invoiceNumber: a.invoice.invoiceNumber, amount: m2(a.amount) })) };
  }

  @Get("invoices")
  @ApiZodQuery(purchaseQuerySchema)
  async invoices(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(purchaseQuerySchema)) q: z.infer<typeof purchaseQuerySchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const where: Prisma.PurchaseInvoiceWhereInput = {
      branchId,
      ...(q.status === "OPEN" ? { status: { in: ["UNPAID", "PARTIALLY_PAID"] } } : q.status ? { status: q.status as Prisma.PurchaseInvoiceWhereInput["status"] } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { OR: [{ invoiceNumber: { contains: q.q, mode: "insensitive" } }, { supplier: { name: { contains: q.q, mode: "insensitive" } } }] } : {}),
    };
    const [rows, total, open] = await this.prisma.$transaction([
      this.prisma.purchaseInvoice.findMany({ where, include: invoiceInclude, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { invoiceDate: "asc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.purchaseInvoice.count({ where }),
      this.prisma.purchaseInvoice.aggregate({ where: { branchId, status: { in: ["UNPAID", "PARTIALLY_PAID"] } }, _sum: { totalAmount: true, amountPaid: true } }),
    ]);
    return { data: rows.map((i) => this.presentInvoice(i)), meta: { ...pageMeta(q.page, q.pageSize, total), outstanding: m2((open._sum.totalAmount ?? ZERO).minus(open._sum.amountPaid ?? ZERO)) } };
  }

  @Post("invoices")
  @RequirePermissions(PERMISSIONS.PURCHASES_MANAGE)
  @ApiZodBody(purchaseInvoiceSchema)
  async createInvoice(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(purchaseInvoiceSchema)) b: z.infer<typeof purchaseInvoiceSchema>) {
    const branchId = await branchFor(this.prisma, auth);
    const supplier = await this.prisma.supplier.findFirst({ where: { id: b.supplierId, deletedAt: null } });
    if (!supplier) throw AppException.validation([{ path: "supplierId", message: "Supplier not found" }]);
    if (b.goodsReceiptId) {
      const g = await this.prisma.goodsReceipt.findUnique({ where: { id: b.goodsReceiptId } });
      if (!g || g.supplierId !== supplier.id) throw AppException.validation([{ path: "goodsReceiptId", message: "That goods receipt is from another supplier" }]);
    }
    const total = D(b.taxableAmount).plus(b.taxAmount);
    const dueDate = b.dueDate ?? (supplier.paymentTermsDays ? new Date(day(b.invoiceDate).getTime() + supplier.paymentTermsDays * 86_400_000).toISOString().slice(0, 10) : null);
    try {
      const inv = await this.prisma.purchaseInvoice.create({ data: { branchId, supplierId: supplier.id, goodsReceiptId: b.goodsReceiptId ?? null, invoiceNumber: b.invoiceNumber, invoiceDate: day(b.invoiceDate), dueDate: dueDate ? day(dueDate) : null, taxableAmount: D(b.taxableAmount), taxAmount: D(b.taxAmount), totalAmount: total, documentUrl: b.documentUrl ?? null }, include: invoiceInclude });
      await this.audit.log({ actorId: auth.userId, branchId, action: "purchase_invoice.create", entityType: "purchase_invoice", entityId: inv.id });
      return { data: this.presentInvoice(inv) };
    } catch (e) {
      if (p2002(e)) throw AppException.conflict("INVOICE_EXISTS", `Bill ${b.invoiceNumber} from ${supplier.name} is already recorded`);
      throw e;
    }
  }

  @Get("payments")
  async payments(@Query("supplierId") supplierId?: string) {
    const rows = await this.prisma.supplierPayment.findMany({ where: supplierId ? { supplierId } : {}, orderBy: { paidAt: "desc" }, take: 100, include: { allocations: { include: { invoice: { select: { invoiceNumber: true } } } } } });
    return { data: rows.map((p) => this.presentPayment(p)) };
  }

  /** Pay a supplier. Without allocations it settles the oldest open bills first; anything left over is an advance. */
  @Post("payments")
  @RequirePermissions(PERMISSIONS.SUPPLIER_PAYMENTS)
  @ApiZodBody(supplierPaymentSchema)
  async pay(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(supplierPaymentSchema)) b: z.infer<typeof supplierPaymentSchema>) {
    const supplier = await this.prisma.supplier.findFirst({ where: { id: b.supplierId, deletedAt: null } });
    if (!supplier) throw AppException.validation([{ path: "supplierId", message: "Supplier not found" }]);
    const amount = D(b.amount);
    const p = await this.prisma.$transaction(async (tx) => {
      const open = await tx.$queryRaw<Array<{ id: string; invoice_number: string; total_amount: Prisma.Decimal; amount_paid: Prisma.Decimal }>>`
        SELECT id, invoice_number, total_amount, amount_paid FROM purchase_invoices
        WHERE supplier_id = ${supplier.id}::uuid AND status IN ('UNPAID', 'PARTIALLY_PAID')
        ORDER BY invoice_date ASC, created_at ASC FOR UPDATE`;
      const dueOf = new Map(open.map((i) => [i.id, D(i.total_amount).minus(i.amount_paid)]));
      let plan: Array<{ invoiceId: string; amount: Prisma.Decimal }>;
      if (b.allocations?.length) {
        plan = b.allocations.map((a, n) => {
          const due = dueOf.get(a.invoiceId);
          if (!due) throw AppException.validation([{ path: `allocations.${n}.invoiceId`, message: "That bill is already paid or isn't from this supplier" }]);
          if (D(a.amount).gt(due)) throw AppException.validation([{ path: `allocations.${n}.amount`, message: `Only ₹${m2(due)} is due on this bill` }]);
          return { invoiceId: a.invoiceId, amount: D(a.amount) };
        });
        const sum = plan.reduce((s, x) => s.plus(x.amount), ZERO);
        if (sum.gt(amount)) throw AppException.validation([{ path: "allocations", message: "Allocations add up to more than the payment" }]);
      } else {
        let left = amount;
        plan = [];
        for (const i of open) {
          if (left.lte(0)) break;
          const take = Prisma.Decimal.min(left, dueOf.get(i.id)!);
          plan.push({ invoiceId: i.id, amount: take });
          left = left.minus(take);
        }
      }
      const pay = await tx.supplierPayment.create({ data: { supplierId: supplier.id, amount, method: b.method, reference: b.reference ?? null, paidAt: new Date(`${b.paidAt}T12:00:00+05:30`), notes: b.notes ?? null, createdById: auth.userId, allocations: { create: plan.filter((x) => x.amount.gt(0)).map((x) => ({ invoiceId: x.invoiceId, amount: x.amount })) } } });
      for (const x of plan) {
        const paid = D(open.find((i) => i.id === x.invoiceId)!.amount_paid).plus(x.amount);
        const total = D(open.find((i) => i.id === x.invoiceId)!.total_amount);
        await tx.purchaseInvoice.update({ where: { id: x.invoiceId }, data: { amountPaid: paid, status: paid.gte(total) ? "PAID" : "PARTIALLY_PAID" } });
      }
      return pay;
    });
    await this.audit.log({ actorId: auth.userId, action: "supplier_payment.create", entityType: "supplier_payment", entityId: p.id, after: { supplierId: supplier.id, amount: b.amount } });
    const full = await this.prisma.supplierPayment.findUniqueOrThrow({ where: { id: p.id }, include: { allocations: { include: { invoice: { select: { invoiceNumber: true } } } } } });
    return { data: this.presentPayment(full) };
  }
}
