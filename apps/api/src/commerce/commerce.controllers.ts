import { Body, Controller, Delete, Get, Headers, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { fromJson, type FulfillmentType, type Prisma } from "@erp/database";
import { trackingSteps } from "@erp/shared-types";
import {
  addCartItemSchema,
  applyCouponSchema,
  cancelOrderSchema,
  checkoutSchema,
  orderQuerySchema,
  placeOrderSchema,
  updateCartItemSchema,
  verifyPaymentSchema,
  type AddCartItemInput,
  type CheckoutInput,
  type PlaceOrderInput,
} from "@erp/validation";
import type { Request, Response } from "express";
import { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser, Idempotent, Public, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { money, pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { CART_TOKEN_HEADER, CartService } from "./cart.service";
import { CheckoutService } from "./checkout.service";
import { CouponService } from "./coupon.service";
import { InvoiceService } from "./invoice.service";
import { OrdersService } from "./orders.service";
import { StoreService } from "./store.service";
import { addDays, istDate } from "./time";

type AuthedRequest = Request & { auth?: AuthContext };

// ======================================================================= store

@ApiTags("store")
@Public()
@Controller("store")
export class StoreController {
  constructor(
    private readonly store: StoreService,
    private readonly prisma: PrismaService,
    private readonly checkout: CheckoutService,
  ) {}

  @Get()
  async info() {
    const [branch, settings] = await Promise.all([this.store.onlineBranch(), this.prisma.businessSettings.findFirst()]);
    const pointValue = Number(settings?.loyaltyPointValue ?? 0);
    return {
      data: {
        name: settings?.businessName ?? branch.name,
        branch: { name: branch.name, addressLine1: branch.addressLine1, city: branch.city, state: branch.state, pincode: branch.pincode, phone: branch.phone, latitude: branch.latitude?.toString() ?? null, longitude: branch.longitude?.toString() ?? null },
        openNow: this.store.isOpen(branch.businessHours),
        hours: branch.businessHours.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.opensAt.localeCompare(b.opensAt)).map((h) => ({ dayOfWeek: h.dayOfWeek, opensAt: h.opensAt, closesAt: h.closesAt, isClosed: h.isClosed })),
        acceptsOnlineOrders: branch.acceptsOnlineOrders,
        delivery: { enabled: branch.deliveryEnabled && branch.latitude !== null, radiusKm: branch.deliveryRadiusKm.toString(), freeDeliveryAbove: money(branch.freeDeliveryAbove) },
        pickup: { enabled: branch.pickupEnabled, leadMinutes: branch.pickupLeadMinutes },
        minOrderValue: branch.minOrderValue.toFixed(2),
        loyalty: { pointValue: pointValue.toFixed(2), pointsPerRupee: Number(settings?.loyaltyPointsPerRupee ?? 0) },
        contact: { phone: settings?.contactPhone ?? branch.phone, whatsapp: settings?.whatsappNumber ?? null, email: settings?.contactEmail ?? null },
      },
    };
  }

  /** Slots for the next 7 days (or one date), with what's still bookable. */
  @Get("slots")
  @ApiZodQuery(z.object({ date: z.iso.date().optional(), leadMinutes: z.coerce.number().int().min(0).optional() }))
  async slots(@Query("date") date?: string, @Query("leadMinutes") leadMinutes?: string) {
    const branch = await this.store.onlineBranch();
    const lead = Math.max(branch.pickupLeadMinutes, Number(leadMinutes) || 0);
    const earliest = new Date(Date.now() + lead * 60_000);
    const today = istDate();
    const dates = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? [date] : Array.from({ length: 7 }, (_, i) => addDays(today, i));
    const data = [];
    for (const d of dates) data.push({ date: d, slots: await this.store.slotsFor(branch, d, earliest) });
    return { data };
  }
}

// ======================================================================== cart

@ApiTags("cart")
@Public()
@Controller("cart")
export class CartController {
  constructor(
    private readonly carts: CartService,
    private readonly coupons: CouponService,
    private readonly prisma: PrismaService,
  ) {}

  private token(req: Request) {
    const t = req.header(CART_TOKEN_HEADER);
    return t && t.length <= 64 ? t : undefined;
  }

  @Get()
  async get(@Req() req: AuthedRequest) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), false);
    return { data: await this.carts.view(cart, req.auth, token) };
  }

  @Post("items")
  @ApiZodBody(addCartItemSchema)
  async add(@Req() req: AuthedRequest, @Body(new ZodPipe(addCartItemSchema)) body: AddCartItemInput) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), true);
    await this.carts.addItem(cart!, body);
    const fresh = await this.prisma.cart.findUniqueOrThrow({ where: { id: cart!.id }, include: { items: true } });
    return { data: await this.carts.view(fresh, req.auth, token) };
  }

  @Patch("items/:id")
  @ApiZodBody(updateCartItemSchema)
  async update(@Req() req: AuthedRequest, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(updateCartItemSchema)) body: z.infer<typeof updateCartItemSchema>) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), false);
    const n = cart ? await this.prisma.cartItem.updateMany({ where: { id, cartId: cart.id }, data: { quantity: body.quantity } }) : { count: 0 };
    if (!n.count) throw AppException.notFound("Cart item");
    return { data: await this.carts.view(await this.reload(cart!.id), req.auth, token) };
  }

  @Delete("items/:id")
  async remove(@Req() req: AuthedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), false);
    if (cart) await this.prisma.cartItem.deleteMany({ where: { id, cartId: cart.id } });
    return { data: await this.carts.view(cart ? await this.reload(cart.id) : null, req.auth, token) };
  }

  @Delete()
  async clear(@Req() req: AuthedRequest) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), false);
    if (cart) {
      await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
      await this.prisma.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
    }
    return { data: await this.carts.view(cart ? await this.reload(cart.id) : null, req.auth, token) };
  }

  @Put("coupon")
  @ApiZodBody(applyCouponSchema)
  async applyCoupon(@Req() req: AuthedRequest, @Body(new ZodPipe(applyCouponSchema)) body: z.infer<typeof applyCouponSchema>) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), true);
    const check = await this.coupons.check(body.code, req.auth?.type === "CUSTOMER" ? req.auth.userId : null);
    if (!check.ok) throw new AppException("COUPON_INVALID", check.message);
    await this.prisma.cart.update({ where: { id: cart!.id }, data: { couponCode: check.coupon.code } });
    return { data: await this.carts.view(await this.reload(cart!.id), req.auth, token) };
  }

  @Delete("coupon")
  async removeCoupon(@Req() req: AuthedRequest) {
    const { cart, token } = await this.carts.cart(req.auth, this.token(req), false);
    if (cart) await this.prisma.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
    return { data: await this.carts.view(cart ? await this.reload(cart.id) : null, req.auth, token) };
  }

  private reload(id: string) {
    return this.prisma.cart.findUniqueOrThrow({ where: { id }, include: { items: true } });
  }
}

// ============================================================ checkout/orders

const orderInclude = {
  items: { include: { addons: true, cakeCustomization: true }, orderBy: { createdAt: "asc" } },
  statusHistory: { orderBy: { createdAt: "asc" } },
  payments: { orderBy: { createdAt: "asc" } },
  refunds: { orderBy: { createdAt: "asc" } },
  deliverySlot: { select: { label: true } },
  invoices: { select: { invoiceNumber: true, issuedAt: true } },
} satisfies Prisma.OrderInclude;

type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export function presentOrder(o: OrderRow, opts: { admin?: boolean } = {}) {
  const steps = trackingSteps(o.fulfillmentType as FulfillmentType);
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    paymentStatus: o.paymentStatus,
    paymentProvider: o.paymentProvider,
    fulfillmentType: o.fulfillmentType,
    channel: o.channel,
    deliveryAddress: o.deliveryAddress,
    scheduledFor: o.scheduledFor,
    slot: o.deliverySlot?.label ?? null,
    couponCode: o.couponCode,
    notes: o.customerNotes,
    items: o.items.map((i) => ({
      id: i.id,
      productVariantId: i.productVariantId,
      productName: i.productName,
      variantName: i.variantName,
      quantity: i.quantity,
      unitPrice: i.unitPrice.toFixed(2),
      addons: i.addons.map((a) => ({ name: a.name, unitPrice: a.unitPrice.toFixed(2), quantity: a.quantity })),
      cake: i.cakeCustomization
        ? { flavour: i.cakeCustomization.flavour, weightKg: i.cakeCustomization.weightKg.toFixed(2), isEggless: i.cakeCustomization.isEggless, shape: i.cakeCustomization.shape, design: i.cakeCustomization.design, messageOnCake: i.cakeCustomization.messageOnCake, referenceImageUrl: i.cakeCustomization.referenceImageUrl, instructions: i.cakeCustomization.instructions }
        : null,
      notes: i.notes,
      lineTotal: i.lineTotal.toFixed(2),
      ...(opts.admin ? { sku: i.sku, kitchenStation: i.kitchenStation } : {}),
    })),
    totals: {
      subtotal: o.subtotal.toFixed(2),
      couponDiscount: o.discountTotal.toFixed(2),
      loyaltyDiscount: o.loyaltyDiscount.toFixed(2),
      taxable: o.taxableAmount.toFixed(2),
      cgst: o.cgstTotal.toFixed(2),
      sgst: o.sgstTotal.toFixed(2),
      igst: o.igstTotal.toFixed(2),
      tax: o.taxTotal.toFixed(2),
      deliveryCharge: o.deliveryCharge.toFixed(2),
      roundOff: o.roundOff.toFixed(2),
      total: o.grandTotal.toFixed(2),
      paid: o.amountPaid.toFixed(2),
      refunded: o.amountRefunded.toFixed(2),
    },
    loyalty: { redeemed: o.loyaltyPointsRedeemed, earned: o.loyaltyPointsEarned },
    tracking: {
      steps: steps.map((s) => ({ status: s, at: o.statusHistory.find((h) => h.toStatus === s)?.createdAt ?? null, done: o.status !== "CANCELLED" && steps.indexOf(o.status as (typeof steps)[number]) >= steps.indexOf(s) })),
      cancelled: o.status === "CANCELLED" ? { at: o.cancelledAt, reason: o.cancelReason, by: o.cancelledBy } : null,
    },
    deliveryPartner: o.deliveryPartnerName ? { name: o.deliveryPartnerName, phone: o.deliveryPartnerPhone } : null,
    canCancel: ["PENDING_PAYMENT", "PLACED", "CONFIRMED"].includes(o.status),
    canPay: o.status === "PENDING_PAYMENT",
    invoice: o.invoices[0] ? { number: o.invoices[0].invoiceNumber, issuedAt: o.invoices[0].issuedAt } : null,
    refunds: o.refunds.map((r) => ({ amount: r.amount.toFixed(2), status: r.status, reason: r.reason, createdAt: r.createdAt })),
    placedAt: o.placedAt,
    createdAt: o.createdAt,
    ...(opts.admin
      ? {
          version: o.version,
          customerId: o.customerId,
          distanceKm: o.deliveryDistanceKm?.toString() ?? null,
          payments: o.payments.map((p) => ({ id: p.id, provider: p.provider, method: p.method, status: p.status, amount: p.amount.toFixed(2), razorpayPaymentId: p.razorpayPaymentId, paidAt: p.paidAt, failureReason: p.failureReason })),
          history: o.statusHistory.map((h) => ({ from: h.fromStatus, to: h.toStatus, at: h.createdAt, by: h.changedById, note: h.note })),
        }
      : {}),
  };
}

function channelOf(req: Request): "WEB" | "ANDROID" | "IOS" {
  const p = req.header("x-client-platform");
  return p === "ANDROID" || p === "IOS" ? p : "WEB";
}

@ApiTags("orders")
@UserTypes("CUSTOMER")
@Controller()
export class OrdersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly checkout: CheckoutService,
    private readonly orders: OrdersService,
    private readonly invoices: InvoiceService,
    private readonly carts: CartService,
  ) {}

  @Post("checkout/quote")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(checkoutSchema)
  async quote(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(checkoutSchema)) body: CheckoutInput) {
    return { data: this.checkout.present(await this.checkout.compute(auth.userId, body), body) };
  }

  /** Needs an Idempotency-Key header: a retried tap or a flaky network never creates a second order. */
  @Post("orders")
  @Idempotent()
  @ApiZodBody(placeOrderSchema)
  async place(@CurrentUser() auth: AuthContext, @Req() req: Request, @Headers("idempotency-key") key: string | undefined, @Body(new ZodPipe(placeOrderSchema)) body: PlaceOrderInput) {
    if (!key || !/^[\w-]{8,64}$/.test(key)) throw AppException.validation([{ path: "Idempotency-Key", message: "Send a unique Idempotency-Key header (8-64 characters)" }]);
    const result = await this.orders.place(auth.userId, body.checkout, body.paymentMethod, key, channelOf(req));
    return { data: { order: presentOrder(await this.load(auth.userId, result.order.id)), payment: result.payment } };
  }

  @Get("orders")
  @ApiZodQuery(orderQuerySchema)
  async list(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(orderQuerySchema)) q: z.infer<typeof orderQuerySchema>) {
    const where: Prisma.OrderWhereInput = {
      customerId: auth.userId,
      ...(q.status === "active" ? { status: { notIn: ["DELIVERED", "CANCELLED"] } } : q.status === "past" ? { status: { in: ["DELIVERED", "CANCELLED"] } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { items: { select: { productName: true, quantity: true } } } }),
      this.prisma.order.count({ where }),
    ]);
    return {
      data: rows.map((o) => ({ id: o.id, orderNumber: o.orderNumber, status: o.status, paymentStatus: o.paymentStatus, fulfillmentType: o.fulfillmentType, total: o.grandTotal.toFixed(2), itemCount: o.items.reduce((s, i) => s + i.quantity, 0), summary: o.items.map((i) => `${i.quantity} × ${i.productName}`).join(", ").slice(0, 120), scheduledFor: o.scheduledFor, createdAt: o.createdAt })),
      meta: pageMeta(q.page, q.pageSize, total),
    };
  }

  @Get("orders/:id")
  async detail(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return { data: presentOrder(await this.load(auth.userId, id)) };
  }

  @Post("orders/:id/pay")
  @HttpCode(HttpStatus.OK)
  async pay(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    const order = await this.prisma.order.findFirst({ where: { id, customerId: auth.userId } });
    if (!order) throw AppException.notFound("Order");
    return { data: await this.orders.paymentHandoff(order) };
  }

  @Post("orders/:id/payments/verify")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(verifyPaymentSchema)
  async verify(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(verifyPaymentSchema)) body: z.infer<typeof verifyPaymentSchema>) {
    await this.orders.verifyPayment(auth.userId, id, body);
    return { data: presentOrder(await this.load(auth.userId, id)) };
  }

  @Post("orders/:id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(cancelOrderSchema)
  async cancel(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelOrderSchema)) body: z.infer<typeof cancelOrderSchema>) {
    await this.load(auth.userId, id);
    await this.orders.cancel(id, "CUSTOMER", auth.userId, body.reason);
    return { data: presentOrder(await this.load(auth.userId, id)) };
  }

  /** Put the same items back in the cart at today's prices (unavailable items are skipped and listed). */
  @Post("orders/:id/reorder")
  @HttpCode(HttpStatus.OK)
  async reorder(@CurrentUser() auth: AuthContext, @Req() req: AuthedRequest, @Param("id", ParseUUIDPipe) id: string) {
    const order = await this.load(auth.userId, id);
    const { cart } = await this.carts.cart(auth, undefined, true);
    const skipped: string[] = [];
    for (const item of order.items) {
      try {
        let cake = undefined;
        if (item.cakeCustomization) {
          const ids = fromJson<Array<{ optionId: string; type: string }>>(item.cakeCustomization.selectedOptions, []).reduce<Record<string, string>>((m, o) => ({ ...m, [o.type]: o.optionId }), {});
          cake = { flavourId: ids.FLAVOUR!, weightId: ids.WEIGHT!, eggPreferenceId: ids.EGG_PREFERENCE, shapeId: ids.SHAPE, designId: ids.DESIGN, messageOnCake: item.cakeCustomization.messageOnCake ?? undefined, referenceImageUrl: item.cakeCustomization.referenceImageUrl ?? undefined, instructions: item.cakeCustomization.instructions ?? undefined };
        }
        const fresh = await this.prisma.cart.findUniqueOrThrow({ where: { id: cart!.id }, include: { items: true } });
        await this.carts.addItem(fresh, { variantId: item.productVariantId, quantity: item.quantity, addons: item.addons.filter((a) => a.addonId).map((a) => ({ addonId: a.addonId!, quantity: a.quantity })), cake, notes: item.notes ?? undefined });
      } catch {
        skipped.push(item.productName);
      }
    }
    const fresh = await this.prisma.cart.findUniqueOrThrow({ where: { id: cart!.id }, include: { items: true } });
    return { data: { cart: await this.carts.view(fresh, req.auth, null), skipped } };
  }

  @Get("orders/:id/invoice.pdf")
  async invoice(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    await this.load(auth.userId, id);
    const pdf = await this.invoices.pdfForOrder(id);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${pdf.filename}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.end(Buffer.from(pdf.bytes));
  }

  private async load(customerId: string, id: string) {
    const o = await this.prisma.order.findFirst({ where: { id, customerId }, include: orderInclude });
    if (!o) throw AppException.notFound("Order");
    return o;
  }
}

export { orderInclude };
