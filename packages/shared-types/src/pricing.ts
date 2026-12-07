/**
 * Order pricing engine. One function prices a cart for the customer apps (quote),
 * the API (the amount actually charged) and later the POS, so the three can never disagree.
 * All money is integer paise.
 *
 * Order of operations (Indian retail convention, prices normally include GST):
 *   1. line subtotal  = (unit price + add-ons + customisation) × quantity
 *   2. coupon         = on eligible lines (whole order, some products or some categories), spread across them
 *   3. loyalty points = on what is left after the coupon, spread across all lines, capped
 *   4. GST per line   = on the net line amount (inclusive or exclusive prices), CGST+SGST or IGST
 *   5. + delivery charge + slot charge (outside GST here: see docs, confirm with your accountant)
 *   6. round to the nearest rupee, keeping the round-off
 */
import {
  computeGst,
  couponDiscount,
  roundBill,
  type CouponRule,
  type Paise,
} from "./money";

export interface PricingLine {
  key: string;
  productId: string;
  categoryId: string;
  quantity: number;
  unitPrice: Paise;
  /** Per unit. */
  addonsTotal: Paise;
  /** Per unit (custom cake extras). */
  customizationCharge: Paise;
  taxRatePercent: number;
}

export interface PricingCoupon extends CouponRule {
  code: string;
  scope: "ORDER" | "PRODUCT" | "CATEGORY";
  productIds?: string[];
  categoryIds?: string[];
}

export interface PricingInput {
  lines: PricingLine[];
  pricesIncludeTax: boolean;
  intraState: boolean;
  coupon?: PricingCoupon | null;
  /** Counter only: a discount the cashier gives by hand (after the coupon, before points). Capped at what is left. */
  manualDiscount?: Paise;
  /** Points the customer wants to use, and what one point is worth. */
  loyalty?: { points: number; pointValue: Paise; balance: number } | null;
  deliveryCharge?: Paise;
  slotCharge?: Paise;
  packagingCharge?: Paise;
}

export interface PricedLine {
  key: string;
  lineSubtotal: Paise;
  couponDiscount: Paise;
  manualDiscount: Paise;
  loyaltyDiscount: Paise;
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  lineTotal: Paise;
}

export interface PricingResult {
  lines: PricedLine[];
  subtotal: Paise;
  customizationCharge: Paise;
  couponDiscount: Paise;
  /** Why the coupon gave nothing, when it didn't. */
  couponMessage: string | null;
  manualDiscount: Paise;
  loyaltyPointsRedeemed: number;
  loyaltyDiscount: Paise;
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  taxTotal: Paise;
  deliveryCharge: Paise;
  slotCharge: Paise;
  packagingCharge: Paise;
  roundOff: Paise;
  grandTotal: Paise;
}

/** At most this share of the order (after coupon) can be paid with points. */
export const MAX_LOYALTY_REDEEM_PERCENT = 50;

/**
 * Split `amount` across `weights` in proportion, in whole paise, so the parts add up exactly
 * (largest remainder method). Zero weights get zero.
 */
export function allocate(amount: Paise, weights: Paise[]): Paise[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (amount === 0 || total === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (amount * w) / total);
  const parts = raw.map(Math.floor);
  let left = amount - parts.reduce((s, p) => s + p, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    if (weights[i]! > 0) {
      parts[i]! += 1;
      left -= 1;
    }
  }
  return parts;
}

function couponEligible(line: PricingLine, coupon: PricingCoupon): boolean {
  if (coupon.scope === "PRODUCT")
    return coupon.productIds?.includes(line.productId) ?? false;
  if (coupon.scope === "CATEGORY")
    return coupon.categoryIds?.includes(line.categoryId) ?? false;
  return true;
}

export function priceOrder(input: PricingInput): PricingResult {
  for (const l of input.lines) {
    if (!Number.isInteger(l.quantity) || l.quantity < 1)
      throw new Error(`Invalid quantity for ${l.key}`);
  }
  const subtotals = input.lines.map(
    (l) => (l.unitPrice + l.addonsTotal + l.customizationCharge) * l.quantity,
  );
  const subtotal = subtotals.reduce((s, v) => s + v, 0);

  // 2. coupon
  let couponTotal = 0;
  let couponMessage: string | null = null;
  let couponParts = subtotals.map(() => 0);
  if (input.coupon) {
    const eligible = subtotals.map((v, i) =>
      couponEligible(input.lines[i]!, input.coupon!) ? v : 0,
    );
    const eligibleTotal = eligible.reduce((s, v) => s + v, 0);
    if (eligibleTotal === 0)
      couponMessage = "This coupon doesn't apply to the items in your cart";
    else if (eligibleTotal < input.coupon.minOrderValue)
      couponMessage = `Add items worth Rs.${((input.coupon.minOrderValue - eligibleTotal) / 100).toFixed(2)} more to use this coupon`;
    else {
      couponTotal = couponDiscount(eligibleTotal, input.coupon);
      couponParts = allocate(couponTotal, eligible);
    }
  }

  // 2b. manual (counter) discount
  const afterCouponOnly = subtotals.map((v, i) => v - couponParts[i]!);
  const manualTotal = Math.max(
    0,
    Math.min(
      input.manualDiscount ?? 0,
      afterCouponOnly.reduce((s, v) => s + v, 0),
    ),
  );
  const manualParts = allocate(manualTotal, afterCouponOnly);

  // 3. loyalty
  const afterCoupon = afterCouponOnly.map((v, i) => v - manualParts[i]!);
  const afterCouponTotal = afterCoupon.reduce((s, v) => s + v, 0);
  let pointsUsed = 0;
  let loyaltyTotal = 0;
  if (
    input.loyalty &&
    input.loyalty.points > 0 &&
    input.loyalty.pointValue > 0
  ) {
    const cap = Math.floor(
      (afterCouponTotal * MAX_LOYALTY_REDEEM_PERCENT) / 100,
    );
    const maxPoints = Math.min(
      input.loyalty.points,
      input.loyalty.balance,
      Math.floor(cap / input.loyalty.pointValue),
    );
    pointsUsed = Math.max(0, maxPoints);
    loyaltyTotal = pointsUsed * input.loyalty.pointValue;
  }
  const loyaltyParts = allocate(loyaltyTotal, afterCoupon);

  // 4. GST per line
  const lines: PricedLine[] = input.lines.map((l, i) => {
    const net = afterCoupon[i]! - loyaltyParts[i]!;
    const gst = computeGst(net, l.taxRatePercent, {
      inclusive: input.pricesIncludeTax,
      intraState: input.intraState,
    });
    return {
      key: l.key,
      lineSubtotal: subtotals[i]!,
      couponDiscount: couponParts[i]!,
      manualDiscount: manualParts[i]!,
      loyaltyDiscount: loyaltyParts[i]!,
      taxable: gst.taxable,
      cgst: gst.cgst,
      sgst: gst.sgst,
      igst: gst.igst,
      lineTotal: gst.total,
    };
  });
  const sum = (f: (l: PricedLine) => number) =>
    lines.reduce((s, l) => s + f(l), 0);

  const deliveryCharge = input.deliveryCharge ?? 0;
  const slotCharge = input.slotCharge ?? 0;
  const packagingCharge = input.packagingCharge ?? 0;
  const beforeRounding =
    sum((l) => l.lineTotal) + deliveryCharge + slotCharge + packagingCharge;
  const { rounded, roundOff } = roundBill(beforeRounding);
  const cgst = sum((l) => l.cgst);
  const sgst = sum((l) => l.sgst);
  const igst = sum((l) => l.igst);

  return {
    lines,
    subtotal,
    customizationCharge: input.lines.reduce(
      (s, l) => s + l.customizationCharge * l.quantity,
      0,
    ),
    couponDiscount: couponTotal,
    couponMessage,
    manualDiscount: manualTotal,
    loyaltyPointsRedeemed: pointsUsed,
    loyaltyDiscount: loyaltyTotal,
    taxable: sum((l) => l.taxable),
    cgst,
    sgst,
    igst,
    taxTotal: cgst + sgst + igst,
    deliveryCharge,
    slotCharge,
    packagingCharge,
    roundOff,
    grandTotal: rounded,
  };
}

// ------------------------------------------------------------------ delivery

export interface DeliveryRule {
  maxDistanceKm: number;
  charge: Paise;
  minOrderValue: Paise;
}

export type DeliveryQuote =
  | {
      deliverable: true;
      charge: Paise;
      distanceKm: number;
      freeDelivery: boolean;
    }
  | {
      deliverable: false;
      reason: "OUT_OF_RANGE" | "BELOW_MINIMUM";
      message: string;
      minOrderValue?: Paise;
    };

/**
 * Delivery charge by distance slab. The first active rule whose distance covers the address wins
 * (rules sorted by distance). Orders above `freeDeliveryAbove` (after discounts) deliver free.
 */
export function deliveryCharge(input: {
  distanceKm: number;
  orderValue: Paise;
  radiusKm: number;
  rules: DeliveryRule[];
  freeDeliveryAbove: Paise | null;
}): DeliveryQuote {
  const { distanceKm, orderValue } = input;
  if (distanceKm > input.radiusKm) {
    return {
      deliverable: false,
      reason: "OUT_OF_RANGE",
      message: `Sorry, we deliver within ${input.radiusKm} km. This address is ${distanceKm.toFixed(1)} km away. You can choose pickup instead.`,
    };
  }
  const rule = [...input.rules]
    .sort((a, b) => a.maxDistanceKm - b.maxDistanceKm)
    .find((r) => distanceKm <= r.maxDistanceKm);
  if (rule && orderValue < rule.minOrderValue) {
    return {
      deliverable: false,
      reason: "BELOW_MINIMUM",
      message: `Minimum order for delivery to this address is Rs.${(rule.minOrderValue / 100).toFixed(0)}`,
      minOrderValue: rule.minOrderValue,
    };
  }
  if (input.rules.length && !rule) {
    return {
      deliverable: false,
      reason: "OUT_OF_RANGE",
      message:
        "Sorry, this address is outside our delivery area. You can choose pickup instead.",
    };
  }
  const free =
    input.freeDeliveryAbove !== null && orderValue >= input.freeDeliveryAbove;
  return {
    deliverable: true,
    charge: free ? 0 : (rule?.charge ?? 0),
    distanceKm,
    freeDelivery: free,
  };
}

/** Straight-line distance in km (used when Google Distance Matrix isn't configured). */
export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Loyalty points earned on an amount (paise), at `pointsPerRupee`. Whole points, rounded down. */
export function pointsEarned(amount: Paise, pointsPerRupee: number): number {
  if (pointsPerRupee <= 0 || amount <= 0) return 0;
  return Math.floor((amount / 100) * pointsPerRupee + 1e-9);
}
