import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { fromJson, Prisma, toJson, type FulfillmentType, type Order, type OrderStatus, type Payment } from "@erp/database";
import { canTransitionOrder, gstStateCode, paiseToRupees, pointsEarned, rupeesToPaise, type OrderActor } from "@erp/shared-types";
import type { CheckoutInput } from "@erp/validation";
import { ENV, type Env } from "../config/env";
import { AuditService } from "../common/audit.service";
import { DocumentNumberService } from "../common/document-number.service";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import { StockService } from "../inventory/stock.service";
import { KitchenService } from "../kitchen/kitchen.service";

const KITCHEN_STATUSES: OrderStatus[] = ["CONFIRMED", "ACCEPTED", "PREPARING"];
import { NotificationService } from "../notifications/notification.service";
import { CheckoutService } from "./checkout.service";
import { PAYMENT_GATEWAY, type PaymentGateway } from "./payment-gateway";

const D = (paise: number) => new Prisma.Decimal(paiseToRupees(paise));
const toPaise = (d: Prisma.Decimal) => rupeesToPaise(d.toFixed(2));

export interface PaymentHandoff {
  provider: "RAZORPAY";
  keyId: string;
  razorpayOrderId: string;
  amount: number; // paise, as Razorpay Checkout expects
  currency: string;
  orderNumber: string;
}

const STATUS_TIMESTAMP: Partial<Record<OrderStatus, keyof Order>> = {
  PLACED: "placedAt",
  ACCEPTED: "acceptedAt",
  READY_FOR_PICKUP: "readyAt",
  DELIVERED: "deliveredAt",
  CANCELLED: "cancelledAt",
};

/**
 * The order lifecycle. Every money-affecting step runs in one database transaction, with
 * conditional updates (coupon usage, loyalty balance, order version) so concurrent requests
 * can't double-spend or skip a state.
 */
@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Orders");
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly checkout: CheckoutService,
    private readonly docs: DocumentNumberService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly stock: StockService,
    private readonly kitchen: KitchenService,
  ) {}

  onModuleInit() {
    if (!this.env.JOBS_ENABLED) return;
    this.timer = setInterval(() => void this.runExpiryJob().catch((e) => this.logger.error(`Order expiry run failed: ${(e as Error).message}`)), 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------------------------------------------------------------- placing

  async place(userId: string, input: CheckoutInput, method: "ONLINE" | "COD", idempotencyKey: string, channel: "WEB" | "ANDROID" | "IOS") {
    const key = `${userId}:${idempotencyKey}`;
    const existing = await this.prisma.order.findUnique({ where: { idempotencyKey: key } });
    if (existing) return { order: existing, payment: existing.status === "PENDING_PAYMENT" ? await this.paymentHandoff(existing) : null, replayed: true };

    const c = await this.checkout.compute(userId, input);
    if (c.issues.length) throw new AppException("CART_ISSUES", c.issues[0]!.message, 422, c.issues.map((i) => ({ path: `items.${i.itemId}`, message: i.message })));
    if (c.blockers.length) throw new AppException("CHECKOUT_BLOCKED", c.blockers[0]!, 422, c.blockers.map((b) => ({ path: "checkout", message: b })));
    if (input.couponCode && !c.coupon) throw new AppException("COUPON_INVALID", c.couponMessage ?? "This coupon can't be used on this order");
    if (method === "COD" && !c.codEnabled) throw new AppException("COD_UNAVAILABLE", "Cash on delivery isn't available. Please pay online.");
    if (method === "ONLINE" && !c.onlineEnabled) throw new AppException("PAYMENTS_NOT_CONFIGURED", "Online payment isn't available right now. Please choose cash on delivery.", 503);

    const p = c.priced;
    const online = method === "ONLINE";
    const pricedLine = new Map(p.lines.map((l) => [l.key, l]));
    const order = await this.prisma.$transaction(async (tx) => {
      const orderNumber = await this.docs.next(tx, c.branch.id, "ORDER");
      const created = await tx.order.create({
        data: {
          orderNumber,
          branchId: c.branch.id,
          customerId: userId,
          channel,
          fulfillmentType: input.fulfillmentType,
          status: online ? "PENDING_PAYMENT" : "PLACED",
          paymentStatus: online ? "PENDING" : "UNPAID",
          paymentProvider: online ? "RAZORPAY" : "CASH_ON_DELIVERY",
          placedAt: online ? null : new Date(),
          addressId: c.address?.id ?? null,
          deliveryAddress: c.address
            ? toJson({ recipientName: c.address.recipientName, phone: c.address.phone, addressLine1: c.address.addressLine1, addressLine2: c.address.addressLine2, landmark: c.address.landmark, city: c.address.city, state: c.address.state, pincode: c.address.pincode, latitude: c.address.latitude?.toString() ?? null, longitude: c.address.longitude?.toString() ?? null })
            : null,
          deliveryDistanceKm: c.distanceKm,
          scheduledFor: c.scheduledFor,
          deliverySlotId: c.slot?.id ?? null,
          couponId: c.coupon?.id ?? null,
          couponCode: c.coupon?.code ?? null,
          customerNotes: input.notes ?? null,
          subtotal: D(p.subtotal),
          discountTotal: D(p.couponDiscount),
          loyaltyDiscount: D(p.loyaltyDiscount),
          taxableAmount: D(p.taxable),
          cgstTotal: D(p.cgst),
          sgstTotal: D(p.sgst),
          igstTotal: D(p.igst),
          taxTotal: D(p.taxTotal),
          deliveryCharge: D(p.deliveryCharge + p.slotCharge),
          customizationCharge: D(p.customizationCharge),
          roundOff: D(p.roundOff),
          grandTotal: D(p.grandTotal),
          loyaltyPointsRedeemed: p.loyaltyPointsRedeemed,
          idempotencyKey: key,
          items: {
            create: c.lines.map((l) => {
              const pl = pricedLine.get(l.id)!;
              return {
                productVariantId: l.variantId,
                productName: l.productName,
                variantName: l.variantName,
                sku: l.sku,
                hsnCode: l.hsnCode,
                catalogType: l.catalogType,
                kitchenStation: l.kitchenStation,
                quantity: l.quantity,
                unitPrice: D(l.unitPrice),
                addonsTotal: D(l.addonsTotal),
                customizationCharge: D(l.cake?.customizationCharge ?? 0),
                lineSubtotal: D(pl.lineSubtotal),
                discountAmount: D(pl.couponDiscount + pl.loyaltyDiscount),
                taxRate: new Prisma.Decimal(l.taxRatePercent),
                taxableAmount: D(pl.taxable),
                cgstAmount: D(pl.cgst),
                sgstAmount: D(pl.sgst),
                igstAmount: D(pl.igst),
                lineTotal: D(pl.lineTotal),
                unitCost: l.costPrice === null ? null : D(l.costPrice),
                notes: l.notes,
                addons: { create: l.addons.map((a) => ({ addonId: a.addonId, name: a.name, unitPrice: D(a.unitPrice), quantity: a.quantity })) },
                ...(l.cake
                  ? {
                      cakeCustomization: {
                        create: {
                          flavour: l.cake.flavour,
                          weightKg: new Prisma.Decimal(l.cake.weightKg),
                          isEggless: l.cake.isEggless,
                          shape: l.cake.shape,
                          design: l.cake.design,
                          messageOnCake: l.cake.messageOnCake,
                          referenceImageUrl: l.cake.referenceImageUrl,
                          instructions: l.cake.instructions,
                          selectedOptions: toJson(l.cake.selectedOptions),
                          customizationCharge: D(l.cake.customizationCharge),
                        },
                      },
                    }
                  : {}),
              };
            }),
          },
          statusHistory: { create: { toStatus: online ? "PENDING_PAYMENT" : "PLACED", changedById: userId, note: online ? "Waiting for online payment" : "Cash on delivery" } },
        },
      });

      // Ready-made items that track stock are set aside now (given back if the order is cancelled or never paid).
      const tracked = await tx.orderItem.findMany({ where: { orderId: created.id, productVariant: { trackStock: true } }, include: { productVariant: { select: { inventoryItem: { select: { id: true } } } } } });
      for (const it of tracked) {
        const itemId = it.productVariant?.inventoryItem?.id;
        if (!itemId) throw new AppException("INSUFFICIENT_STOCK", `${it.productName} is sold out`);
        await this.stock.remove(tx, { branchId: c.branch.id, inventoryItemId: itemId, quantity: it.quantity, type: "SALE_ONLINE", referenceType: "ORDER_ITEM", referenceId: it.id, keyBase: `SALE_ONLINE:${it.id}`, performedById: userId });
      }

      if (c.coupon) {
        const n = await tx.$executeRaw`UPDATE coupons SET used_count = used_count + 1 WHERE id = ${c.coupon.id} AND (usage_limit_total IS NULL OR used_count < usage_limit_total)`;
        if (n !== 1) throw new AppException("COUPON_EXHAUSTED", "This coupon has just been fully used");
        await tx.couponUsage.create({ data: { couponId: c.coupon.id, userId, orderId: created.id, discountAmount: D(p.couponDiscount) } });
      }
      if (p.loyaltyPointsRedeemed > 0) {
        const rows = await tx.$queryRaw<{ loyalty_balance: number }[]>`
          UPDATE users SET loyalty_balance = loyalty_balance - ${p.loyaltyPointsRedeemed} OUTPUT inserted.loyalty_balance WHERE id = ${userId} AND loyalty_balance >= ${p.loyaltyPointsRedeemed}`;
        if (!rows[0]) throw new AppException("LOYALTY_BALANCE", "You don't have enough reward points for this");
        await tx.loyaltyTransaction.create({ data: { userId, type: "REDEEM", points: -p.loyaltyPointsRedeemed, balanceAfter: rows[0].loyalty_balance, referenceType: "ORDER", referenceId: created.id, note: `Used on order ${orderNumber}` } });
      }
      await tx.cartItem.deleteMany({ where: { cart: { userId, branchId: c.branch.id } } });
      await tx.cart.updateMany({ where: { userId, branchId: c.branch.id }, data: { couponCode: null } });
      return created;
    });

    if (!online) {
      this.notify.orderStatus(order.id, "PLACED");
      return { order, payment: null, replayed: false };
    }
    try {
      return { order, payment: await this.paymentHandoff(order), replayed: false };
    } catch (e) {
      // Couldn't reach the payment provider: release the coupon and points straight away.
      await this.cancel(order.id, "SYSTEM", null, "Payment could not be started").catch(() => undefined);
      throw e;
    }
  }

  /** Razorpay order for an unpaid order (reuses an open one), so the app can open Razorpay Checkout. */
  async paymentHandoff(order: Order): Promise<PaymentHandoff> {
    if (order.status !== "PENDING_PAYMENT") throw new AppException("NOT_AWAITING_PAYMENT", "This order isn't waiting for payment");
    const open = await this.prisma.payment.findFirst({ where: { orderId: order.id, provider: "RAZORPAY", status: "CREATED" }, orderBy: { createdAt: "desc" } });
    const amount = toPaise(order.grandTotal);
    let razorpayOrderId = open?.razorpayOrderId ?? null;
    if (!razorpayOrderId) {
      const g = await this.gateway.createOrder(amount, order.orderNumber, { orderId: order.id });
      razorpayOrderId = g.id;
      await this.prisma.payment.create({ data: { orderId: order.id, provider: "RAZORPAY", amount: order.grandTotal, razorpayOrderId } });
    }
    return { provider: "RAZORPAY", keyId: this.gateway.publicKey!, razorpayOrderId, amount, currency: "INR", orderNumber: order.orderNumber };
  }

  // --------------------------------------------------------------- payments

  /** Checkout callback from the app. The signature proves Razorpay saw this payment for this order. */
  async verifyPayment(userId: string, orderId: string, body: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) {
    const payment = await this.prisma.payment.findFirst({ where: { razorpayOrderId: body.razorpayOrderId, orderId, order: { customerId: userId } } });
    if (!payment) throw AppException.notFound("Payment");
    if (!this.gateway.verifyPaymentSignature(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature)) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { failureReason: "Signature mismatch" } });
      await this.audit.log({ actorId: userId, action: "payment.signature_mismatch", entityType: "payment", entityId: payment.id });
      throw new AppException("PAYMENT_VERIFICATION_FAILED", "We couldn't verify this payment. If money was deducted it will be confirmed or refunded automatically.", 400);
    }
    return this.capture(payment, body.razorpayPaymentId, null, "checkout");
  }

  /**
   * Mark a Razorpay payment captured and the order placed. Idempotent: the checkout callback and the
   * webhook can both arrive, in any order. A payment that lands after the order expired is refunded.
   */
  async capture(payment: Payment, razorpayPaymentId: string, method: Payment["method"] | null, source: "checkout" | "webhook", capturedAmount?: number) {
    let placed = false;
    let refundOrder = false;
    const order = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WITH (UPDLOCK, ROWLOCK, HOLDLOCK) WHERE id = ${payment.orderId}`;
      const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
      const current = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId } });
      if (fresh.status === "CAPTURED") return current;
      if (capturedAmount !== undefined && capturedAmount !== toPaise(fresh.amount)) {
        await tx.payment.update({ where: { id: fresh.id }, data: { failureReason: `Amount mismatch: got ${capturedAmount} paise` } });
        throw new AppException("PAYMENT_AMOUNT_MISMATCH", "Payment amount doesn't match the order", 400);
      }
      await tx.payment.update({ where: { id: fresh.id }, data: { status: "CAPTURED", razorpayPaymentId, signatureVerified: true, method: method ?? fresh.method, paidAt: new Date(), failureReason: null } });
      const amountPaid = current.amountPaid.plus(fresh.amount);
      if (current.status === "PENDING_PAYMENT") {
        placed = true;
        return tx.order.update({
          where: { id: current.id },
          data: { status: "PLACED", placedAt: new Date(), paymentStatus: "PAID", amountPaid, version: { increment: 1 }, statusHistory: { create: { fromStatus: "PENDING_PAYMENT", toStatus: "PLACED", note: `Paid online (${source})` } } },
        });
      }
      refundOrder = current.status === "CANCELLED";
      return tx.order.update({ where: { id: current.id }, data: { amountPaid, paymentStatus: "PAID" } });
    });
    if (placed) this.notify.orderStatus(order.id, "PLACED");
    if (refundOrder) {
      this.logger.warn(`Payment ${razorpayPaymentId} arrived for cancelled order ${order.orderNumber}; refunding`);
      await this.refund(order.id, toPaise(order.amountPaid.minus(order.amountRefunded)), "Payment received after the order was cancelled", null);
    }
    return this.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  }

  /** Razorpay webhook (signature already checked). Stored once per event id, so retries are harmless. */
  async handleWebhook(eventId: string, event: { event: string; payload: Record<string, { entity: Record<string, unknown> }> }) {
    try {
      await this.prisma.paymentWebhookEvent.create({ data: { provider: "RAZORPAY", eventId, eventType: event.event, payload: toJson(event) } });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") return { duplicate: true };
      throw e;
    }
    let error: string | null = null;
    try {
      const pay = event.payload.payment?.entity as { id: string; order_id: string; amount: number; method?: string; error_description?: string } | undefined;
      if ((event.event === "payment.captured" || event.event === "order.paid") && pay) {
        const payment = await this.prisma.payment.findUnique({ where: { razorpayOrderId: pay.order_id } });
        if (payment) await this.capture(payment, pay.id, methodOf(pay.method), "webhook", pay.amount);
      } else if (event.event === "payment.failed" && pay) {
        await this.prisma.payment.updateMany({ where: { razorpayOrderId: pay.order_id, status: "CREATED" }, data: { failureReason: pay.error_description?.slice(0, 300) ?? "Payment failed" } });
      } else if (event.event === "refund.processed" || event.event === "refund.failed") {
        const refund = event.payload.refund?.entity as { id: string } | undefined;
        if (refund) await this.prisma.refund.updateMany({ where: { razorpayRefundId: refund.id }, data: { status: event.event === "refund.processed" ? "COMPLETED" : "FAILED", processedAt: new Date() } });
      }
    } catch (e) {
      error = (e as Error).message;
    }
    await this.prisma.paymentWebhookEvent.update({ where: { provider_eventId: { provider: "RAZORPAY", eventId } }, data: { processedAt: new Date(), error } });
    return { duplicate: false, error };
  }

  // ------------------------------------------------------------ transitions

  /** Staff moves an order along. `version` must match what the staff member saw (no lost updates). */
  async transition(orderId: string, to: OrderStatus, actor: { userId: string; type: OrderActor }, opts: { version?: number; note?: string; deliveryPartnerName?: string; deliveryPartnerPhone?: string } = {}) {
    if (to === "CANCELLED") return this.cancel(orderId, actor.type, actor.userId, opts.note ?? "Cancelled by the store", opts.version);
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw AppException.notFound("Order");
    const check = canTransitionOrder(order.status as OrderStatus, to, { fulfillmentType: order.fulfillmentType as FulfillmentType, actor: actor.type });
    if (!check.ok) throw new AppException("INVALID_TRANSITION", check.reason, 409);
    if (opts.version !== undefined && opts.version !== order.version) throw AppException.conflict("STALE_ORDER", "This order was just updated by someone else. Refresh and try again.");

    const updated = await this.prisma.$transaction(async (tx) => {
      const stamp = STATUS_TIMESTAMP[to];
      const n = await tx.order.updateMany({
        where: { id: orderId, version: order.version, status: order.status },
        data: {
          status: to,
          version: { increment: 1 },
          ...(stamp ? { [stamp]: new Date() } : {}),
          ...(opts.deliveryPartnerName ? { deliveryPartnerName: opts.deliveryPartnerName } : {}),
          ...(opts.deliveryPartnerPhone ? { deliveryPartnerPhone: opts.deliveryPartnerPhone } : {}),
        },
      });
      if (n.count !== 1) throw AppException.conflict("STALE_ORDER", "This order was just updated by someone else. Refresh and try again.");
      await tx.orderStatusHistory.create({ data: { orderId, fromStatus: order.status, toStatus: to, changedById: actor.userId, note: opts.note ?? null } });
      if (to === "DELIVERED") await this.completeDelivered(tx, orderId, actor.userId);
      // Once the store commits to the order, the kitchen gets its tickets.
      const kot = KITCHEN_STATUSES.includes(to) ? await this.kitchen.createForOrder(tx, orderId) : 0;
      return { order: await tx.order.findUniqueOrThrow({ where: { id: orderId } }), kot };
    }).then(({ order: o, kot }) => {
      if (kot > 0) this.kitchen.changed(o.branchId, "order.accepted");
      return o;
    });
    await this.audit.log({ actorId: actor.userId, branchId: order.branchId, action: "order.status", entityType: "order", entityId: orderId, before: { status: order.status }, after: { status: to } });
    this.notify.orderStatus(orderId, to);
    return updated;
  }

  /** Delivered/picked up: collect COD, issue the GST invoice, award points and referral bonus, count sales. */
  private async completeDelivered(tx: Prisma.TransactionClient, orderId: string, staffId: string) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, customer: { select: { id: true, fullName: true, referredById: true } } } });
    if (order.paymentProvider === "CASH_ON_DELIVERY" && order.paymentStatus !== "PAID") {
      await tx.payment.create({ data: { orderId, provider: "CASH_ON_DELIVERY", method: "CASH", status: "CAPTURED", amount: order.grandTotal, collectedById: staffId, paidAt: new Date() } });
      await tx.order.update({ where: { id: orderId }, data: { paymentStatus: "PAID", amountPaid: order.grandTotal } });
    }

    const branch = await tx.branch.findUniqueOrThrow({ where: { id: order.branchId } });
    const invoiceNumber = await this.docs.next(tx, order.branchId, "INVOICE");
    await tx.invoice.create({
      data: {
        branchId: order.branchId,
        invoiceNumber,
        type: "ONLINE_ORDER",
        orderId,
        customerName: order.customer.fullName,
        // Where the goods are delivered decides the place of supply; pickup is the branch's own state.
        placeOfSupply: (order.deliveryAddress && gstStateCode(fromJson<{ state: string }>(order.deliveryAddress).state)) || branch.stateCode,
        taxableAmount: order.taxableAmount,
        cgstAmount: order.cgstTotal,
        sgstAmount: order.sgstTotal,
        igstAmount: order.igstTotal,
        totalAmount: order.grandTotal,
      },
    });

    const settings = await tx.businessSettings.findFirst();
    const perRupee = Number(settings?.loyaltyPointsPerRupee ?? 0);
    const earnOn = toPaise(order.grandTotal) - toPaise(order.deliveryCharge);
    const points = pointsEarned(earnOn, perRupee);
    if (points > 0) await this.credit(tx, order.customerId, points, "EARN", orderId, `Earned on order ${order.orderNumber}`);
    if (points > 0) await tx.order.update({ where: { id: orderId }, data: { loyaltyPointsEarned: points } });

    const bonus = settings?.referralBonusPoints ?? 0;
    if (bonus > 0 && order.customer.referredById) {
      const delivered = await tx.order.count({ where: { customerId: order.customerId, status: "DELIVERED" } });
      if (delivered === 1) await this.credit(tx, order.customer.referredById, bonus, "REFERRAL_BONUS", orderId, `${order.customer.fullName?.split(" ")[0] ?? "A friend"} placed their first order`);
    }

    for (const item of order.items) {
      await tx.product.updateMany({ where: { variants: { some: { id: item.productVariantId } } }, data: { totalSold: { increment: item.quantity } } });
    }
  }

  private async credit(tx: Prisma.TransactionClient, userId: string, points: number, type: "EARN" | "REFERRAL_BONUS" | "ADJUST", orderId: string, note: string) {
    const rows = await tx.$queryRaw<{ loyalty_balance: number }[]>`UPDATE users SET loyalty_balance = loyalty_balance + ${points} OUTPUT inserted.loyalty_balance WHERE id = ${userId}`;
    await tx.loyaltyTransaction.create({ data: { userId, type, points, balanceAfter: rows[0]!.loyalty_balance, referenceType: "ORDER", referenceId: orderId, note } });
  }

  /** Cancel and undo: coupon use, points spent, and a full refund of anything paid online. */
  async cancel(orderId: string, actor: OrderActor, actorId: string | null, reason: string, version?: number) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw AppException.notFound("Order");
    const check = canTransitionOrder(order.status as OrderStatus, "CANCELLED", { fulfillmentType: order.fulfillmentType as FulfillmentType, actor });
    if (!check.ok) throw new AppException("INVALID_TRANSITION", check.reason, 409);
    if (version !== undefined && version !== order.version) throw AppException.conflict("STALE_ORDER", "This order was just updated by someone else. Refresh and try again.");

    const cancelled = await this.prisma.$transaction(async (tx) => {
      const n = await tx.order.updateMany({
        where: { id: orderId, version: order.version, status: order.status },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason, cancelledBy: actor, version: { increment: 1 }, ...(order.paymentStatus === "PENDING" ? { paymentStatus: "FAILED" } : {}) },
      });
      if (n.count !== 1) throw AppException.conflict("STALE_ORDER", "This order was just updated. Refresh and try again.");
      await tx.orderStatusHistory.create({ data: { orderId, fromStatus: order.status, toStatus: "CANCELLED", changedById: actorId, note: reason } });
      const usage = await tx.couponUsage.findUnique({ where: { orderId } });
      if (usage) {
        await tx.couponUsage.delete({ where: { id: usage.id } });
        await tx.$executeRaw`UPDATE coupons SET used_count = CASE WHEN used_count > 0 THEN used_count - 1 ELSE 0 END WHERE id = ${usage.couponId}`;
      }
      if (order.loyaltyPointsRedeemed > 0) await this.credit(tx, order.customerId, order.loyaltyPointsRedeemed, "ADJUST", orderId, `Points returned: order ${order.orderNumber} cancelled`);
      await tx.payment.updateMany({ where: { orderId, status: "CREATED" }, data: { status: "FAILED", failureReason: "Order cancelled" } });
      const lines = await tx.orderItem.findMany({ where: { orderId }, select: { id: true } });
      for (const l of lines) await this.stock.reverse(tx, "ORDER_ITEM", l.id, "ORDER_CANCEL_REVERSAL", "ORDER_CANCEL", actorId, `Order ${order.orderNumber} cancelled`);
      await this.kitchen.cancelFor(tx, { orderId });
      return tx.order.findUniqueOrThrow({ where: { id: orderId } });
    });
    this.kitchen.changed(order.branchId, "order.cancelled");
    await this.audit.log({ actorId, branchId: order.branchId, action: "order.cancel", entityType: "order", entityId: orderId, before: { status: order.status }, after: { status: "CANCELLED", reason } });
    const refundable = toPaise(cancelled.amountPaid.minus(cancelled.amountRefunded));
    if (refundable > 0) await this.refund(orderId, refundable, `Order cancelled: ${reason}`, actorId);
    this.notify.orderStatus(orderId, "CANCELLED");
    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  }

  /** Refund online payments through Razorpay (cash refunds are recorded by staff, Phase 7). */
  async refund(orderId: string, amountPaise: number, reason: string, actorId: string | null) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: { where: { status: "CAPTURED" }, orderBy: { paidAt: "desc" } } } });
    const left = toPaise(order.amountPaid.minus(order.amountRefunded));
    if (amountPaise <= 0 || amountPaise > left) throw AppException.validation([{ path: "amount", message: `Refund can be at most Rs.${paiseToRupees(left)}` }]);
    const payment = order.payments.find((p) => p.provider === "RAZORPAY" && p.razorpayPaymentId);
    // Record first, then call the provider, so a crash in between leaves a visible PROCESSING refund to reconcile.
    const refund = await this.prisma.refund.create({
      data: { orderId, paymentId: payment?.id ?? null, amount: D(amountPaise), reason, status: payment ? "PROCESSING" : "APPROVED", method: payment ? payment.method : "CASH", requestedById: actorId, approvedById: actorId },
    });
    if (payment) {
      try {
        const r = await this.gateway.refund(payment.razorpayPaymentId!, amountPaise, { orderId, refundId: refund.id });
        await this.prisma.refund.update({ where: { id: refund.id }, data: { razorpayRefundId: r.id, status: r.status === "processed" ? "COMPLETED" : "PROCESSING", processedAt: r.status === "processed" ? new Date() : null } });
      } catch (e) {
        await this.prisma.refund.update({ where: { id: refund.id }, data: { status: "FAILED" } });
        await this.audit.log({ actorId, action: "order.refund_failed", entityType: "order", entityId: orderId, after: { amountPaise, error: (e as Error).message } });
        throw e;
      }
    }
    const refunded = order.amountRefunded.plus(D(amountPaise));
    await this.prisma.order.update({ where: { id: orderId }, data: { amountRefunded: refunded, paymentStatus: refunded.gte(order.amountPaid) ? "REFUNDED" : "PARTIALLY_REFUNDED" } });
    await this.audit.log({ actorId, branchId: order.branchId, action: "order.refund", entityType: "order", entityId: orderId, after: { amount: paiseToRupees(amountPaise), reason } });
    return this.prisma.refund.findUniqueOrThrow({ where: { id: refund.id } });
  }

  // ------------------------------------------------------------------- jobs

  /** Cancel online orders whose payment never completed, releasing coupons and points. */
  async runExpiryJob(now = new Date()): Promise<number> {
    const lock = await this.redis.set("lock:jobs:order-expiry", "1", "EX", 55, "NX");
    if (lock !== "OK") return 0;
    try {
      const cutoff = new Date(now.getTime() - this.env.PENDING_PAYMENT_TTL_MINUTES * 60_000);
      const stale = await this.prisma.order.findMany({ where: { status: "PENDING_PAYMENT", createdAt: { lt: cutoff } }, select: { id: true }, take: 200 });
      let n = 0;
      for (const o of stale) {
        try {
          await this.cancel(o.id, "SYSTEM", null, "Payment was not completed in time");
          n++;
        } catch (e) {
          this.logger.warn(`Could not expire order ${o.id}: ${(e as Error).message}`);
        }
      }
      return n;
    } finally {
      await this.redis.del("lock:jobs:order-expiry");
    }
  }
}

function methodOf(m: string | undefined): Payment["method"] {
  switch (m) {
    case "upi":
      return "UPI";
    case "card":
      return "CARD";
    case "netbanking":
      return "NET_BANKING";
    case "wallet":
      return "WALLET";
    default:
      return m ? "OTHER" : null;
  }
}
