import { z } from "zod";
import { email, gstin, indianMobile, pagination, pincode } from "./common";

const isoDate = z.iso.date();
const nullable = <T extends z.ZodType>(s: T) => s.nullable().optional();
/** Empty input clears an optional text field. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const dashboardQuerySchema = z
  .object({ from: isoDate.optional(), to: isoDate.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, { path: ["to"], message: "End date must be on or after the start date" });

export const customerQuerySchema = pagination.extend({
  status: z.enum(["ACTIVE", "SUSPENDED", "BLOCKED"]).optional(),
  sort: z.enum(["recent", "spent", "orders"]).default("recent"),
});

export const loyaltyAdjustSchema = z.object({
  points: z
    .number()
    .int()
    .min(-100_000)
    .max(100_000)
    .refine((n) => n !== 0, "Enter a number of points other than zero"),
  note: z.string().trim().min(3, "Say why (shown to the customer)").max(200),
});

export const customerStatusSchema = z.object({
  status: z.enum(["ACTIVE", "BLOCKED"]),
  reason: z.string().trim().min(3).max(300),
});

export const businessSettingsSchema = z
  .object({
    businessName: z.string().trim().min(2).max(120),
    legalName: optionalText(160),
    logoUrl: nullable(z.url().max(500)),
    gstin: nullable(gstin),
    pan: nullable(z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Enter a valid PAN")),
    fssaiLicenseNo: nullable(z.string().trim().regex(/^\d{14}$/, "FSSAI licence number is 14 digits")),
    contactPhone: nullable(indianMobile),
    contactEmail: nullable(email),
    whatsappNumber: nullable(indianMobile),
    pricesIncludeTax: z.boolean(),
    loyaltyPointsPerRupee: z.string().regex(/^\d{1,4}(\.\d{1,4})?$/, "Up to 4 decimals"),
    loyaltyPointValue: z.string().regex(/^\d{1,4}(\.\d{1,4})?$/, "Up to 4 decimals"),
    referralBonusPoints: z.number().int().min(0).max(100_000),
    paymentConfig: z.object({ cod: z.boolean(), online: z.boolean() }),
    invoiceConfig: z.object({ footerNote: z.string().trim().max(300).optional(), termsText: z.string().trim().max(1000).optional() }),
  })
  .partial()
  .refine((v) => !v.paymentConfig || v.paymentConfig.cod || v.paymentConfig.online, { path: ["paymentConfig"], message: "Keep at least one payment method on" });

export const branchSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    addressLine1: z.string().trim().min(3).max(200),
    addressLine2: optionalText(200),
    city: z.string().trim().min(2).max(80),
    state: z.string().trim().min(2).max(80),
    pincode,
    phone: nullable(indianMobile),
    gstin: nullable(gstin),
    isActive: z.boolean(),
  })
  .partial();

export const holidaySchema = z.object({
  date: isoDate,
  reason: z.string().trim().max(120).optional(),
  acceptPreorders: z.boolean().default(false),
});

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export type BusinessSettingsInput = z.infer<typeof businessSettingsSchema>;
export type BranchInput = z.infer<typeof branchSchema>;
