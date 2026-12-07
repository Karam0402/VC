import { z } from "zod";

/** Indian mobile number, normalised to E.164 (+91XXXXXXXXXX). */
export const indianMobile = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .transform((v) => v.replace(/^(\+91|91|0)(?=[6-9]\d{9}$)/, ""))
  .refine((v) => /^[6-9]\d{9}$/.test(v), "Enter a valid 10 digit Indian mobile number")
  .transform((v) => `+91${v}`);

export const pincode = z.string().trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6 digit PIN code");

/** GSTIN: 2 digit state code + PAN + entity + 'Z' + checksum. */
export const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Enter a valid GSTIN");

export const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));

/** Money as a string with at most 2 decimals; never a float. */
export const moneyString = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter a valid amount");

/** Quantity with up to 3 decimals (kg, litres). */
export const quantityString = z
  .string()
  .trim()
  .regex(/^\d{1,11}(\.\d{1,3})?$/, "Enter a valid quantity");

export const uuid = z.uuid();

export const otpCode = z.string().regex(/^\d{6}$/, "OTP must be 6 digits");

/** At least 8 chars with upper, lower and a digit. */
export const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128)
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), "Use upper and lower case letters and a number");

export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().max(64).optional(),
  q: z.string().trim().max(100).optional(),
});

export type Pagination = z.infer<typeof pagination>;

export const dateRange = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
  })
  .refine((r) => r.from <= r.to, { message: "'from' must be before 'to'", path: ["from"] });

type NoDefaults<T extends z.ZodRawShape> = { [K in keyof T]: T[K] extends z.ZodDefault<infer I> ? I : T[K] };

/**
 * The "edit" form of an object schema: every field optional and no defaults filled in.
 * (zod's own .partial() still applies .default() values, which would reset fields a PATCH didn't mention.)
 */
export function patchOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(schema.shape)) shape[k] = v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : (v as z.ZodType);
  return z.object(shape as unknown as NoDefaults<T>).partial();
}
