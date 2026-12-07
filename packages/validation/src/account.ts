import { z } from "zod";
import { email, indianMobile, pincode, patchOf } from "./common";

const isoDate = z.iso.date();

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(80),
    email: email.nullable(),
    avatarUrl: z.url().max(500).nullable(),
    dateOfBirth: isoDate.nullable(),
    anniversaryDate: isoDate.nullable(),
    promoOptIn: z.boolean(),
  })
  .partial();

export const addressSchema = z.object({
  label: z.enum(["HOME", "WORK", "OTHER"]).default("HOME"),
  recipientName: z.string().trim().min(2).max(80),
  phone: indianMobile,
  addressLine1: z.string().trim().min(3).max(200),
  addressLine2: z.string().trim().max(200).optional(),
  landmark: z.string().trim().max(120).optional(),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode,
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  googlePlaceId: z.string().max(300).optional(),
  isDefault: z.boolean().default(false),
});

export const updateAddressSchema = patchOf(addressSchema);

export const createRoleSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{2,47}$/, "Use letters, digits and underscores"),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(z.string()).default([]),
});

export const updateRoleSchema = createRoleSchema.omit({ code: true, permissions: true }).partial();

export const setRolePermissionsSchema = z.object({ permissions: z.array(z.string()).max(500) });

export const setUserRolesSchema = z.object({
  roles: z
    .array(z.object({ roleId: z.uuid(), branchId: z.uuid().nullable().default(null) }))
    .max(20),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type AddressInput = z.infer<typeof addressSchema>;

export const deviceTokenSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: z.enum(["WEB", "ANDROID", "IOS"]),
});
