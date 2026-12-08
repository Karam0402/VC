import { z } from "zod";
import { indianMobile, moneyString, pagination, patchOf } from "./common";

const isoDate = z.iso.date();
const positiveMoney = moneyString.refine((v) => Number(v) > 0, "Must be more than 0");
const pin = z.string().regex(/^\d{4,6}$/, "PIN is 4 to 6 digits");

export const openSessionSchema = z.object({
  terminalId: z.uuid(),
  openingCash: moneyString,
});

export const cashMovementSchema = z.object({
  type: z.enum(["PAY_IN", "PAY_OUT"]),
  amount: positiveMoney,
  reason: z.string().trim().min(3).max(200),
});

export const closeSessionSchema = z.object({
  countedCash: moneyString,
  notes: z.string().trim().max(500).optional(),
});

export const posLineSchema = z.object({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(999),
  addons: z
    .array(
      z.object({
        addonId: z.uuid(),
        quantity: z.number().int().min(1).max(20),
      }),
    )
    .max(20)
    .default([]),
  notes: z.string().trim().max(200).optional(),
});

const posPaymentSchema = z.object({
  method: z.enum(["CASH", "UPI", "CARD", "WALLET", "OTHER"]),
  amount: positiveMoney,
  /** UPI reference / card approval code / last 4 digits. */
  reference: z.string().trim().max(60).optional(),
});

/** What the cashier has rung up. Prices always come from the catalogue; only the cashier's discount is typed. */
export const posCartSchema = z.object({
  items: z.array(posLineSchema).min(1, "Add at least one item").max(100),
  customerId: z.uuid().nullable().optional(),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: indianMobile.optional(),
  couponCode: z.string().trim().toUpperCase().max(30).optional(),
  loyaltyPoints: z.number().int().min(0).max(1_000_000).default(0),
  manualDiscount: z
    .object({
      type: z.enum(["AMOUNT", "PERCENT"]),
      value: moneyString,
      reason: z.string().trim().min(3).max(200),
    })
    .refine((d) => d.type !== "PERCENT" || Number(d.value) <= 100, {
      path: ["value"],
      message: "A percentage can't be more than 100",
    })
    .optional(),
});

export const createPosSaleSchema = posCartSchema.extend({
  sessionId: z.uuid(),
  /** Park the bill (table, customer still choosing) instead of taking payment. */
  hold: z.object({ label: z.string().trim().min(1).max(40) }).optional(),
  payments: z.array(posPaymentSchema).max(5).default([]),
});

export const updateHeldSaleSchema = posCartSchema.extend({
  holdLabel: z.string().trim().min(1).max(40).optional(),
});

export const completeHeldSaleSchema = z.object({
  sessionId: z.uuid(),
  payments: z.array(posPaymentSchema).min(1).max(5),
});

/** A manager's PIN when the cashier lacks the permission themselves. */
const approval = { approverPin: pin.optional() };

export const cancelPosSaleSchema = z.object({
  reason: z.string().trim().min(3).max(300),
  ...approval,
});

export const posRefundSchema = z.object({
  /** Items being returned; the refund is their share of what was paid. */
  items: z
    .array(z.object({ itemId: z.uuid(), quantity: z.number().int().min(1) }))
    .min(1)
    .max(100),
  method: z.enum(["CASH", "UPI", "CARD", "WALLET", "OTHER"]),
  reason: z.string().trim().min(3).max(300),
  /** Put the returned goods back in stock (only for items that track stock and can be sold again). */
  restock: z.boolean().default(false),
  ...approval,
});

export const posSaleQuerySchema = pagination.extend({
  sessionId: z.uuid().optional(),
  status: z.enum(["HELD", "COMPLETED", "CANCELLED", "REFUNDED"]).optional(),
  date: isoDate.optional(),
});

export const dayReportQuerySchema = z.object({ date: isoDate.optional() });

export const quickCustomerSchema = z.object({
  phone: indianMobile,
  fullName: z.string().trim().min(2).max(80),
});

export const setPosPinSchema = z.object({
  pin,
  currentPassword: z.string().min(1).max(128),
});

export type PosCartInput = z.infer<typeof posCartSchema>;
export type CreatePosSaleInput = z.infer<typeof createPosSaleSchema>;

/** A till: name, short code (printed on bills) and the receipt paper width. */
export const terminalSchema = z.object({
  name: z.string().trim().min(2).max(40),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,16}$/, "Letters, numbers and dashes only"),
  paperWidthMm: z.union([z.literal(58), z.literal(80)]).default(80),
  isActive: z.boolean().default(true),
});
export const updateTerminalSchema = patchOf(terminalSchema);
