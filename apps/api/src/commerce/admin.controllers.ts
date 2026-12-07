import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS, rupeesToPaise } from "@erp/shared-types";
import {
  adminOrderQuerySchema,
  branchDeliverySettingsSchema,
  businessHoursSchema,
  couponSchema,
  deliveryRuleSchema,
  deliverySlotSchema,
  pagination,
  refundSchema,
  updateCouponSchema,
  updateOrderStatusSchema,
  type CouponInput,
} from "@erp/validation";
import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { money, pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { CatalogCacheService } from "../catalog/catalog-cache.service";
import { orderInclude, presentOrder } from "./commerce.controllers";
import { InvoiceService } from "./invoice.service";
import { OrdersService } from "./orders.service";
import { PAYMENT_GATEWAY, type PaymentGateway } from "./payment-gateway";
import { StoreService } from "./store.service";
import { addDays, istStartOfDay } from "./time";
import { Inject } from "@nestjs/common";

// ================================================================ admin orders

@ApiTags("admin: orders")
@Controller("admin/orders")
export class AdminOrdersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly invoices: InvoiceService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ORDERS_VIEW)
  @ApiZodQuery(adminOrderQuerySchema)
  async list(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(adminOrderQuerySchema)) q: z.infer<typeof adminOrderQuerySchema>) {
    const where: Prisma.OrderWhereInput = {
      ...(auth.branchId ? { branchId: auth.branchId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.fulfillmentType ? { fulfillmentType: q.fulfillmentType } : {}),
      ...(q.paymentStatus ? { paymentStatus: q.paymentStatus } : {}),
      ...(q.date ? { OR: [{ scheduledFor: { gte: istStartOfDay(q.date), lt: istStartOfDay(addDays(q.date, 1)) } }, { scheduledFor: null, createdAt: { gte: istStartOfDay(q.date), lt: istStartOfDay(addDays(q.date, 1)) } }] } : {}),
    };
    // Date and search each use OR, so they are combined with AND rather than one replacing the other.
    if (q.q) {
      // Prisma passes "contains" text straight into LIKE, so % and _ are escaped to be searched as typed.
      const text = q.q.replace(/[\\%_]/g, (c) => `\\${c}`);
      where.AND = [{ OR: [{ orderNumber: { contains: text, mode: "insensitive" } }, await this.customerMatch(text)] }];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { customer: { select: { fullName: true, phone: true } }, deliverySlot: { select: { label: true } }, _count: { select: { items: true } } } }),
      this.prisma.order.count({ where }),
    ]);
    return {
      data: rows.map((o) => ({ id: o.id, orderNumber: o.orderNumber, status: o.status, paymentStatus: o.paymentStatus, paymentProvider: o.paymentProvider, fulfillmentType: o.fulfillmentType, channel: o.channel, customer: o.customer, total: o.grandTotal.toFixed(2), items: o._count.items, scheduledFor: o.scheduledFor, slot: o.deliverySlot?.label ?? null, createdAt: o.createdAt, version: o.version })),
      meta: pageMeta(q.page, q.pageSize, total),
    };
  }

  /**
   * Customers whose phone or name contains the search text. Looked up first through the trigram
   * indexes (a relation filter makes Prisma join users twice and scan every order). `text` is already LIKE-escaped. A very broad
   * search such as "9" falls back to the relation filter so no matching order is ever left out.
   */
  private async customerMatch(text: string): Promise<Prisma.OrderWhereInput> {
    const cap = 1000;
    const like = `%${text}%`;
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM users WHERE phone LIKE ${like} UNION SELECT id FROM users WHERE full_name ILIKE ${like} LIMIT ${cap + 1}`;
    if (rows.length > cap) return { customer: { OR: [{ phone: { contains: text } }, { fullName: { contains: text, mode: "insensitive" } }] } };
    return { customerId: { in: rows.map((r) => r.id) } };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.ORDERS_VIEW)
  async detail(@Param("id", ParseUUIDPipe) id: string) {
    const o = await this.prisma.order.findUnique({ where: { id }, include: { ...orderInclude, customer: { select: { id: true, fullName: true, phone: true, email: true } } } });
    if (!o) throw AppException.notFound("Order");
    return { data: { ...presentOrder(o, { admin: true }), customer: o.customer } };
  }

  @Patch(":id/status")
  @RequirePermissions(PERMISSIONS.ORDERS_UPDATE_STATUS)
  @ApiZodBody(updateOrderStatusSchema)
  async status(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateOrderStatusSchema)) body: z.infer<typeof updateOrderStatusSchema>) {
    if (body.status === "CANCELLED" && !auth.permissions.has(PERMISSIONS.ORDERS_CANCEL)) throw AppException.forbidden("You can't cancel orders");
    await this.orders.transition(id, body.status, { userId: auth.userId, type: "STAFF" }, body);
    return this.detail(id);
  }

  @Post(":id/refunds")
  @RequirePermissions(PERMISSIONS.ORDERS_REFUND)
  @ApiZodBody(refundSchema)
  async refund(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(refundSchema)) body: z.infer<typeof refundSchema>) {
    const refund = await this.orders.refund(id, rupeesToPaise(body.amount), body.reason, auth.userId);
    return { data: { id: refund.id, amount: refund.amount.toFixed(2), status: refund.status } };
  }

  @Get(":id/invoice.pdf")
  @RequirePermissions(PERMISSIONS.ORDERS_VIEW)
  async invoice(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    const pdf = await this.invoices.pdfForOrder(id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${pdf.filename}"`);
    res.end(Buffer.from(pdf.bytes));
  }
}

// =============================================================== admin coupons

function presentCoupon(c: Prisma.CouponGetPayload<{ include: { products: true; categories: true } }>) {
  return {
    id: c.id,
    code: c.code,
    title: c.title,
    description: c.description,
    discountType: c.discountType,
    discountValue: c.discountValue.toFixed(2),
    maxDiscount: money(c.maxDiscount),
    minOrderValue: c.minOrderValue.toFixed(2),
    scope: c.scope,
    productIds: c.products.map((p) => p.productId),
    categoryIds: c.categories.map((p) => p.categoryId),
    firstOrderOnly: c.firstOrderOnly,
    usageLimitTotal: c.usageLimitTotal,
    usageLimitPerUser: c.usageLimitPerUser,
    usedCount: c.usedCount,
    validOnline: c.validOnline,
    validInPos: c.validInPos,
    isPublic: c.isPublic,
    startsAt: c.startsAt,
    expiresAt: c.expiresAt,
    isActive: c.isActive,
  };
}

@ApiTags("admin: coupons")
@RequirePermissions(PERMISSIONS.COUPONS_MANAGE)
@Controller("admin/coupons")
export class AdminCouponsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: CatalogCacheService,
  ) {}

  @Get()
  @ApiZodQuery(pagination)
  async list(@Query(new ZodPipe(pagination)) q: z.infer<typeof pagination>) {
    const where: Prisma.CouponWhereInput = { deletedAt: null, ...(q.q ? { OR: [{ code: { contains: q.q, mode: "insensitive" } }, { title: { contains: q.q, mode: "insensitive" } }] } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.coupon.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { products: true, categories: true } }),
      this.prisma.coupon.count({ where }),
    ]);
    return { data: rows.map(presentCoupon), meta: pageMeta(q.page, q.pageSize, total) };
  }

  @Post()
  @ApiZodBody(couponSchema)
  async create(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(couponSchema)) body: CouponInput) {
    const { productIds, categoryIds, ...rest } = body;
    const coupon = await this.prisma.coupon.create({
      data: { ...rest, startsAt: new Date(rest.startsAt), expiresAt: new Date(rest.expiresAt), products: { create: productIds.map((productId) => ({ productId })) }, categories: { create: categoryIds.map((categoryId) => ({ categoryId })) } },
      include: { products: true, categories: true },
    });
    await this.audit.log({ actorId: auth.userId, action: "coupon.create", entityType: "coupon", entityId: coupon.id, after: presentCoupon(coupon) });
    await this.cache.bust();
    return { data: presentCoupon(coupon) };
  }

  @Patch(":id")
  @ApiZodBody(updateCouponSchema)
  async update(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateCouponSchema)) body: z.infer<typeof updateCouponSchema>) {
    const before = await this.prisma.coupon.findFirst({ where: { id, deletedAt: null }, include: { products: true, categories: true } });
    if (!before) throw AppException.notFound("Coupon");
    const { productIds, categoryIds, startsAt, expiresAt, ...rest } = body;
    const start = startsAt ? new Date(startsAt) : before.startsAt;
    const end = expiresAt ? new Date(expiresAt) : before.expiresAt;
    if (end <= start) throw AppException.validation([{ path: "expiresAt", message: "Must end after it starts" }]);
    const coupon = await this.prisma.$transaction(async (tx) => {
      if (productIds) {
        await tx.couponProduct.deleteMany({ where: { couponId: id } });
        await tx.couponProduct.createMany({ data: productIds.map((productId) => ({ couponId: id, productId })) });
      }
      if (categoryIds) {
        await tx.couponCategory.deleteMany({ where: { couponId: id } });
        await tx.couponCategory.createMany({ data: categoryIds.map((categoryId) => ({ couponId: id, categoryId })) });
      }
      return tx.coupon.update({ where: { id }, data: { ...rest, startsAt: start, expiresAt: end }, include: { products: true, categories: true } });
    });
    await this.audit.log({ actorId: auth.userId, action: "coupon.update", entityType: "coupon", entityId: id, before: presentCoupon(before), after: presentCoupon(coupon) });
    await this.cache.bust();
    return { data: presentCoupon(coupon) };
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const c = await this.prisma.coupon.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw AppException.notFound("Coupon");
    // Keep the row (orders reference it) but free the code for reuse.
    await this.prisma.coupon.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, code: `${c.code}~${Date.now().toString(36)}` } });
    await this.audit.log({ actorId: auth.userId, action: "coupon.delete", entityType: "coupon", entityId: id });
    await this.cache.bust();
  }
}

// ======================================================== admin store settings

@ApiTags("admin: store")
@Controller("admin/store")
export class AdminStoreController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: StoreService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.SETTINGS_VIEW)
  async get() {
    const b = await this.store.onlineBranch();
    const rules = await this.prisma.deliveryChargeRule.findMany({ where: { branchId: b.id }, orderBy: { maxDistanceKm: "asc" } });
    const slots = await this.prisma.deliveryTimeSlot.findMany({ where: { branchId: b.id }, orderBy: { startsAt: "asc" } });
    return {
      data: {
        branchId: b.id,
        latitude: b.latitude?.toString() ?? null,
        longitude: b.longitude?.toString() ?? null,
        acceptsOnlineOrders: b.acceptsOnlineOrders,
        deliveryEnabled: b.deliveryEnabled,
        pickupEnabled: b.pickupEnabled,
        deliveryRadiusKm: b.deliveryRadiusKm.toString(),
        minOrderValue: b.minOrderValue.toFixed(2),
        freeDeliveryAbove: money(b.freeDeliveryAbove),
        pickupLeadMinutes: b.pickupLeadMinutes,
        hours: b.businessHours,
        deliveryRules: rules.map((r) => ({ id: r.id, maxDistanceKm: r.maxDistanceKm.toString(), charge: r.charge.toFixed(2), minOrderValue: r.minOrderValue.toFixed(2), isActive: r.isActive })),
        slots: slots.map((s) => ({ id: s.id, label: s.label, startsAt: s.startsAt, endsAt: s.endsAt, maxOrders: s.maxOrders, extraCharge: s.extraCharge.toFixed(2), isActive: s.isActive })),
      },
    };
  }

  @Patch()
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(branchDeliverySettingsSchema)
  async update(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(branchDeliverySettingsSchema)) body: z.infer<typeof branchDeliverySettingsSchema>) {
    const b = await this.store.onlineBranch();
    await this.prisma.branch.update({ where: { id: b.id }, data: body });
    await this.audit.log({ actorId: auth.userId, branchId: b.id, action: "store.settings", entityType: "branch", entityId: b.id, after: body });
    return this.get();
  }

  @Put("hours")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(businessHoursSchema)
  async hours(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(businessHoursSchema)) body: z.infer<typeof businessHoursSchema>) {
    const b = await this.store.onlineBranch();
    for (const d of body.days) if (!d.isClosed && d.closesAt <= d.opensAt) throw AppException.validation([{ path: "days", message: "Closing time must be after opening time" }]);
    await this.prisma.$transaction([this.prisma.businessHour.deleteMany({ where: { branchId: b.id } }), this.prisma.businessHour.createMany({ data: body.days.map((d) => ({ ...d, branchId: b.id })) })]);
    await this.audit.log({ actorId: auth.userId, branchId: b.id, action: "store.hours", entityType: "branch", entityId: b.id, after: body });
    return this.get();
  }

  @Post("delivery-rules")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(deliveryRuleSchema)
  async addRule(@Body(new ZodPipe(deliveryRuleSchema)) body: z.infer<typeof deliveryRuleSchema>) {
    const b = await this.store.onlineBranch();
    await this.prisma.deliveryChargeRule.create({ data: { ...body, branchId: b.id } });
    return this.get();
  }

  @Delete("delivery-rules/:id")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  async removeRule(@Param("id", ParseUUIDPipe) id: string) {
    await this.prisma.deliveryChargeRule.deleteMany({ where: { id } });
    return this.get();
  }

  @Post("slots")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  @ApiZodBody(deliverySlotSchema)
  async addSlot(@Body(new ZodPipe(deliverySlotSchema)) body: z.infer<typeof deliverySlotSchema>) {
    const b = await this.store.onlineBranch();
    await this.prisma.deliveryTimeSlot.create({ data: { ...body, branchId: b.id } });
    return this.get();
  }

  @Patch("slots/:id")
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  async updateSlot(@Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ isActive: z.boolean().optional(), maxOrders: z.number().int().min(1).nullable().optional() }))) body: { isActive?: boolean; maxOrders?: number | null }) {
    await this.prisma.deliveryTimeSlot.updateMany({ where: { id }, data: body });
    return this.get();
  }
}

// ==================================================================== webhook

@ApiTags("payments")
@Public()
@Controller("payments")
export class PaymentWebhookController {
  constructor(
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly orders: OrdersService,
  ) {}

  /** Razorpay → us. Verified with the webhook secret over the exact bytes received. */
  @Post("razorpay/webhook")
  @HttpCode(HttpStatus.OK)
  async razorpay(@Req() req: Request & { rawBody?: Buffer }) {
    const signature = req.header("x-razorpay-signature") ?? "";
    if (!req.rawBody || !this.gateway.verifyWebhookSignature(req.rawBody, signature)) throw new AppException("INVALID_SIGNATURE", "Invalid webhook signature", 400);
    const body = JSON.parse(req.rawBody.toString("utf8")) as { event: string; payload: Record<string, { entity: Record<string, unknown> }>; created_at?: number };
    const eventId = req.header("x-razorpay-event-id") ?? `${body.event}:${(body.payload.payment?.entity as { id?: string } | undefined)?.id ?? (body.payload.refund?.entity as { id?: string } | undefined)?.id ?? body.created_at}`;
    const result = await this.orders.handleWebhook(eventId, body);
    return { data: { received: true, duplicate: result.duplicate } };
  }
}

// ============================================================ notifications

@ApiTags("me")
@Controller("me/notifications")
export class MyNotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiZodQuery(pagination)
  async list(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(pagination)) q: z.infer<typeof pagination>) {
    const where = { userId: auth.userId, channel: "IN_APP" as const };
    const [rows, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { data: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, data: n.data, readAt: n.readAt, createdAt: n.createdAt })), meta: { ...pageMeta(q.page, q.pageSize, total), unread } };
  }

  @Post("read")
  @HttpCode(HttpStatus.NO_CONTENT)
  async markRead(@CurrentUser() auth: AuthContext) {
    await this.prisma.notification.updateMany({ where: { userId: auth.userId, channel: "IN_APP", readAt: null }, data: { readAt: new Date() } });
  }
}
