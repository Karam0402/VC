import { z } from "zod";
import { moneyString, pagination, timeOfDay, patchOf } from "./common";

const couponCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,24}$/, "Enter a valid coupon code");

// ------------------------------------------------------------------- cart

export const cakeCustomizationSchema = z.object({
  flavourId: z.uuid(),
  weightId: z.uuid(),
  eggPreferenceId: z.uuid().optional(),
  shapeId: z.uuid().optional(),
  designId: z.uuid().optional(),
  messageOnCake: z.string().trim().max(80).optional(),
  referenceImageUrl: z.url().max(500).optional(),
  instructions: z.string().trim().max(500).optional(),
});

export const addCartItemSchema = z.object({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(50),
  addons: z.array(z.object({ addonId: z.uuid(), quantity: z.number().int().min(1).max(20) })).max(20).default([]),
  cake: cakeCustomizationSchema.optional(),
  notes: z.string().trim().max(200).optional(),
});

export const updateCartItemSchema = z.object({ quantity: z.number().int().min(1).max(50) });
export const applyCouponSchema = z.object({ code: couponCode });

// --------------------------------------------------------------- checkout

const isoDate = z.iso.date();

export const checkoutSchema = z
  .object({
    fulfillmentType: z.enum(["DELIVERY", "PICKUP"]),
    addressId: z.uuid().optional(),
    /** Delivery / pickup date (IST). Omit for "as soon as possible". */
    scheduledDate: isoDate.optional(),
    slotId: z.uuid().optional(),
    couponCode: couponCode.optional(),
    loyaltyPoints: z.number().int().min(0).max(1_000_000).default(0),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.fulfillmentType === "PICKUP" || !!v.addressId, { path: ["addressId"], message: "Choose a delivery address" })
  .refine((v) => !v.slotId || !!v.scheduledDate, { path: ["scheduledDate"], message: "Choose a date for this time slot" });

export const placeOrderSchema = z.object({
  checkout: checkoutSchema,
  paymentMethod: z.enum(["ONLINE", "COD"]),
});

export const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().min(5).max(64),
  razorpayPaymentId: z.string().min(5).max(64),
  razorpaySignature: z.string().regex(/^[a-f0-9]{64}$/, "Invalid signature"),
});

export const cancelOrderSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const orderQuerySchema = pagination.extend({
  status: z.enum(["active", "past", "all"]).default("all"),
});

// ----------------------------------------------------------------- admin

export const ORDER_STATUS_VALUES = ["PENDING_PAYMENT", "PLACED", "CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"] as const;

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUS_VALUES),
  note: z.string().trim().max(300).optional(),
  /** Optimistic lock: the version the staff member was looking at. */
  version: z.number().int().min(0),
  deliveryPartnerName: z.string().trim().max(80).optional(),
  deliveryPartnerPhone: z.string().trim().max(20).optional(),
});

export const adminOrderQuerySchema = pagination.extend({
  status: z.enum(ORDER_STATUS_VALUES).optional(),
  fulfillmentType: z.enum(["DELIVERY", "PICKUP"]).optional(),
  paymentStatus: z.enum(["UNPAID", "PENDING", "PAID", "PARTIALLY_REFUNDED", "REFUNDED", "FAILED"]).optional(),
  date: isoDate.optional(),
});

export const refundSchema = z.object({
  amount: moneyString,
  reason: z.string().trim().min(3).max(300),
});

const couponFields = {
  code: couponCode,
  title: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).nullable().optional(),
  discountType: z.enum(["PERCENTAGE", "FIXED"]),
  discountValue: moneyString,
  maxDiscount: moneyString.nullable().optional(),
  minOrderValue: moneyString.default("0"),
  scope: z.enum(["ORDER", "PRODUCT", "CATEGORY"]).default("ORDER"),
  productIds: z.array(z.uuid()).max(500).default([]),
  categoryIds: z.array(z.uuid()).max(200).default([]),
  firstOrderOnly: z.boolean().default(false),
  usageLimitTotal: z.number().int().min(1).nullable().optional(),
  usageLimitPerUser: z.number().int().min(1).nullable().default(1),
  validOnline: z.boolean().default(true),
  validInPos: z.boolean().default(false),
  isPublic: z.boolean().default(true),
  startsAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  isActive: z.boolean().default(true),
};

const couponChecks = <T extends z.ZodType<{ discountType?: string; discountValue?: string; startsAt?: string; expiresAt?: string; scope?: string; productIds?: string[]; categoryIds?: string[] }>>(s: T) =>
  s
    .refine((v) => v.discountType !== "PERCENTAGE" || v.discountValue === undefined || Number(v.discountValue) <= 100, { path: ["discountValue"], message: "A percentage can't be more than 100" })
    .refine((v) => !v.startsAt || !v.expiresAt || new Date(v.expiresAt) > new Date(v.startsAt), { path: ["expiresAt"], message: "Must end after it starts" })
    .refine((v) => v.scope !== "PRODUCT" || (v.productIds?.length ?? 0) > 0, { path: ["productIds"], message: "Pick at least one product" })
    .refine((v) => v.scope !== "CATEGORY" || (v.categoryIds?.length ?? 0) > 0, { path: ["categoryIds"], message: "Pick at least one category" });

export const couponSchema = couponChecks(z.object(couponFields));
export const updateCouponSchema = couponChecks(patchOf(z.object(couponFields)));

export const deliveryRuleSchema = z.object({
  maxDistanceKm: z.number().positive().max(100),
  charge: moneyString,
  minOrderValue: moneyString.default("0"),
  isActive: z.boolean().default(true),
});

export const deliverySlotSchema = z
  .object({
    label: z.string().trim().min(2).max(40),
    startsAt: timeOfDay,
    endsAt: timeOfDay,
    maxOrders: z.number().int().min(1).nullable().optional(),
    extraCharge: moneyString.default("0"),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "Must end after it starts" });

export const businessHoursSchema = z.object({
  days: z
    .array(z.object({ dayOfWeek: z.number().int().min(0).max(6), opensAt: timeOfDay, closesAt: timeOfDay, isClosed: z.boolean().default(false) }))
    .min(1)
    .max(14),
});

export const branchDeliverySettingsSchema = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    acceptsOnlineOrders: z.boolean(),
    deliveryEnabled: z.boolean(),
    pickupEnabled: z.boolean(),
    deliveryRadiusKm: z.number().positive().max(100),
    minOrderValue: moneyString,
    freeDeliveryAbove: moneyString.nullable(),
    pickupLeadMinutes: z.number().int().min(0).max(24 * 60),
  })
  .partial();

export type AddCartItemInput = z.infer<typeof addCartItemSchema>;
export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
export type CouponInput = z.infer<typeof couponSchema>;
