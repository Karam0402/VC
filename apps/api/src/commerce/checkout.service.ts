import { Inject, Injectable } from "@nestjs/common";
import type { Coupon, CustomerAddress, DeliveryTimeSlot } from "@erp/database";
import { gstStateCode, paiseToRupees, rupeesToPaise, type PricingResult } from "@erp/shared-types";
import type { CheckoutInput } from "@erp/validation";
import { ENV, type Env } from "../config/env";
import { PrismaService } from "../common/prisma.service";
import { CouponService } from "./coupon.service";
import { PAYMENT_GATEWAY, type PaymentGateway } from "./payment-gateway";
import { PricingService, type LineIssue, type ResolvedLine } from "./pricing.service";
import { presentLine, toRaw } from "./cart.service";
import { StoreService } from "./store.service";
import { istDate, istInstant } from "./time";

export interface CheckoutComputation {
  branch: Awaited<ReturnType<StoreService["onlineBranch"]>>;
  lines: ResolvedLine[];
  issues: LineIssue[];
  blockers: string[];
  priced: PricingResult;
  address: CustomerAddress | null;
  distanceKm: number | null;
  slot: DeliveryTimeSlot | null;
  scheduledFor: Date | null;
  coupon: Coupon | null;
  /** The code that was tried (from the request or saved on the cart), applied or not. */
  couponCode: string | null;
  couponMessage: string | null;
  loyalty: { balance: number; pointValue: number; pointsPerRupee: number };
  intraState: boolean;
  codEnabled: boolean;
  onlineEnabled: boolean;
}

const r = paiseToRupees;

/**
 * Prices a customer's cart for a given delivery/pickup choice and lists everything that would stop
 * the order. Used for the live checkout summary and again, unchanged, when the order is placed.
 */
@Injectable()
export class CheckoutService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly prisma: PrismaService,
    private readonly store: StoreService,
    private readonly pricing: PricingService,
    private readonly coupons: CouponService,
  ) {}

  async compute(userId: string, input: CheckoutInput, now = new Date()): Promise<CheckoutComputation> {
    const branch = await this.store.onlineBranch();
    const [cart, settings, user] = await Promise.all([
      this.prisma.cart.findUnique({ where: { userId_branchId: { userId, branchId: branch.id } }, include: { items: { orderBy: { createdAt: "asc" } } } }),
      this.prisma.businessSettings.findFirst(),
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { loyaltyBalance: true } }),
    ]);
    const blockers: string[] = [];
    if (!branch.acceptsOnlineOrders) blockers.push("The store isn't taking online orders right now");

    // ---- when
    let slot: DeliveryTimeSlot | null = null;
    let scheduledFor: Date | null = null;
    const items = cart?.items ?? [];
    if (!items.length) blockers.push("Your cart is empty");

    if (input.slotId) {
      slot = branch.deliverySlots.find((s) => s.id === input.slotId) ?? null;
      if (!slot) blockers.push("That time slot is no longer offered");
    } else if (input.scheduledDate) {
      blockers.push("Choose a time slot for that date");
    }
    const at = slot && input.scheduledDate ? istInstant(input.scheduledDate, slot.startsAt) : now;
    const { lines, issues } = await this.pricing.resolve(items.map(toRaw), branch.id, at);

    const leadMinutes = Math.max(branch.pickupLeadMinutes, ...lines.map((l) => l.prepTimeMinutes), 0);
    const advanceHours = Math.max(0, ...lines.map((l) => l.advanceOrderHours));
    const earliest = new Date(now.getTime() + Math.max(leadMinutes * 60_000, advanceHours * 3_600_000));
    if (slot && input.scheduledDate) {
      const views = await this.store.slotsFor(branch, input.scheduledDate, earliest);
      const view = views.find((v) => v.id === slot!.id);
      if (!view?.available) {
        blockers.push(
          view?.reason === "FULL" ? "That time slot is full. Please pick another." : view?.reason === "CLOSED" ? "The store is closed on that day" : advanceHours ? `Some items need ${advanceHours} hours notice. Please pick a later slot.` : "That time slot is too soon. Please pick a later one.",
        );
      }
      scheduledFor = istInstant(input.scheduledDate, slot.startsAt);
    } else {
      if (advanceHours > 0 && lines.length) blockers.push(`Some items need ${advanceHours} hours notice. Choose a date and time slot.`);
      if (!this.store.isOpen(branch.businessHours, now)) blockers.push("The store is closed right now. Choose a date and time slot to order ahead.");
      const holiday = await this.store.holiday(branch.id, istDate(now));
      if (holiday) blockers.push(`The store is closed today${holiday.reason ? ` (${holiday.reason})` : ""}. Choose another day.`);
    }
    issues.push(...(await this.pricing.dailyLimitIssues(lines, branch.id, input.scheduledDate ?? istDate(now))));

    // ---- coupon
    let coupon: Coupon | null = null;
    let couponMessage: string | null = null;
    let rule = null;
    const code = input.couponCode ?? cart?.couponCode ?? null;
    if (code) {
      const check = await this.coupons.check(code, userId, now);
      if (check.ok) {
        coupon = check.coupon;
        rule = check.rule;
      } else couponMessage = check.message;
    }

    // ---- where
    const intraStateFor = (state: string) => (gstStateCode(state) ?? state.trim().toLowerCase()) === (gstStateCode(branch.state) ?? branch.stateCode);
    let address: CustomerAddress | null = null;
    let intraState = true;
    if (input.fulfillmentType === "PICKUP" && !branch.pickupEnabled) blockers.push("Pickup isn't available right now");
    if (input.fulfillmentType === "DELIVERY") {
      address = input.addressId ? await this.prisma.customerAddress.findFirst({ where: { id: input.addressId, userId } }) : null;
      if (!address) blockers.push("Choose a delivery address");
      else intraState = intraStateFor(address.state);
    }

    const pointValue = settings ? Math.round(Number(settings.loyaltyPointValue) * 100) : 0;
    const loyalty = pointValue > 0 && input.loyaltyPoints > 0 ? { points: input.loyaltyPoints, pointValue, balance: user.loyaltyBalance } : null;
    const base = { pricesIncludeTax: settings?.pricesIncludeTax ?? true, intraState, coupon: rule, loyalty, slotCharge: slot ? rupeesToPaise(slot.extraCharge.toFixed(2)) : 0 };

    // Delivery charge depends on the order value after discounts, so price twice.
    let priced = this.pricing.price(lines, base);
    let distanceKm: number | null = null;
    if (address) {
      const valueForDelivery = priced.subtotal - priced.couponDiscount;
      const quote = await this.store.deliveryQuote(branch, address, valueForDelivery);
      if (quote.deliverable) {
        distanceKm = quote.distanceKm;
        priced = this.pricing.price(lines, { ...base, deliveryCharge: quote.charge });
      } else {
        blockers.push(quote.message);
        distanceKm = "distanceKm" in quote ? (quote as { distanceKm: number }).distanceKm : null;
      }
    }
    if (code && rule && priced.couponMessage) couponMessage = priced.couponMessage;
    const minOrder = rupeesToPaise(branch.minOrderValue.toFixed(2));
    if (lines.length && priced.subtotal < minOrder) blockers.push(`Minimum order is Rs.${r(minOrder)}`);

    const paymentConfig = (settings?.paymentConfig ?? {}) as { cod?: boolean; online?: boolean };
    return {
      branch,
      lines,
      issues,
      blockers,
      priced,
      address,
      distanceKm,
      slot,
      scheduledFor,
      coupon: priced.couponDiscount > 0 ? coupon : null,
      couponCode: code,
      couponMessage,
      loyalty: { balance: user.loyaltyBalance, pointValue, pointsPerRupee: Number(settings?.loyaltyPointsPerRupee ?? 0) },
      intraState,
      codEnabled: paymentConfig.cod !== false,
      onlineEnabled: paymentConfig.online !== false && this.gateway.enabled,
    };
  }

  present(c: CheckoutComputation, input: CheckoutInput) {
    const p = c.priced;
    return {
      items: c.lines.map(presentLine),
      issues: c.issues,
      blockers: c.blockers,
      canPlaceOrder: c.blockers.length === 0 && c.issues.length === 0 && c.lines.length > 0,
      fulfillment: { type: input.fulfillmentType, addressId: c.address?.id ?? null, distanceKm: c.distanceKm },
      schedule: { scheduledFor: c.scheduledFor, slot: c.slot ? { id: c.slot.id, label: c.slot.label } : null },
      coupon: c.couponCode ? { code: c.couponCode, applied: !!c.coupon, message: c.couponMessage } : null,
      loyalty: { balance: c.loyalty.balance, pointValue: r(c.loyalty.pointValue), pointsUsed: p.loyaltyPointsRedeemed, enabled: c.loyalty.pointValue > 0 },
      payment: { online: c.onlineEnabled, cod: c.codEnabled, razorpayKeyId: c.onlineEnabled ? this.gateway.publicKey : null },
      totals: {
        subtotal: r(p.subtotal),
        couponDiscount: r(p.couponDiscount),
        loyaltyDiscount: r(p.loyaltyDiscount),
        customizationCharge: r(p.customizationCharge),
        taxable: r(p.taxable),
        cgst: r(p.cgst),
        sgst: r(p.sgst),
        igst: r(p.igst),
        tax: r(p.taxTotal),
        deliveryCharge: r(p.deliveryCharge),
        slotCharge: r(p.slotCharge),
        roundOff: r(p.roundOff),
        total: r(p.grandTotal),
      },
    };
  }
}
