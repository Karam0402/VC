import { z } from "zod";
import { moneyString, pagination, timeOfDay, patchOf } from "./common";

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, digits and hyphens")
  .max(120);
const httpsUrl = z.url({ protocol: /^https$/ }).max(500);
const catalogType = z.enum(["FOOD", "BAKERY"]);
const dietType = z.enum(["VEG", "EGG", "NON_VEG"]);
const kitchenStation = z.enum(["FOOD_KITCHEN", "BAKERY", "BEVERAGE", "NONE"]);
const nonNegativeMoney = moneyString;
const positiveMoney = moneyString.refine((v) => Number(v) > 0, "Must be more than 0");

// ------------------------------------------------------------------ categories

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: slug.optional(),
  parentId: z.uuid().nullable().optional(),
  catalogType,
  description: z.string().trim().max(500).optional(),
  imageUrl: httpsUrl.nullable().optional(),
  bannerUrl: httpsUrl.nullable().optional(),
  displayOrder: z.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().default(true),
  showOnHome: z.boolean().default(false),
});

export const updateCategorySchema = patchOf(createCategorySchema);

export const reorderSchema = z.object({
  /** Ids in the desired order. */
  ids: z.array(z.uuid()).min(1).max(500),
});

// -------------------------------------------------------------------- products

export const variantSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9-_]{1,31}$/, "2-32 letters, digits, - or _"),
    barcode: z.string().trim().regex(/^[0-9A-Za-z-]{4,32}$/, "Invalid barcode").nullable().optional(),
    mrp: positiveMoney,
    sellingPrice: nonNegativeMoney,
    costPrice: nonNegativeMoney.nullable().optional(),
    weightGrams: z.number().int().positive().max(100_000).nullable().optional(),
    servesPeople: z.number().int().positive().max(500).nullable().optional(),
    trackStock: z.boolean().default(false),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
    displayOrder: z.number().int().min(0).optional(),
  })
  .refine((v) => Number(v.sellingPrice) <= Number(v.mrp), { message: "Selling price cannot exceed MRP", path: ["sellingPrice"] });

export const updateVariantSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    barcode: z.string().trim().regex(/^[0-9A-Za-z-]{4,32}$/).nullable(),
    mrp: positiveMoney,
    sellingPrice: nonNegativeMoney,
    costPrice: nonNegativeMoney.nullable(),
    weightGrams: z.number().int().positive().max(100_000).nullable(),
    servesPeople: z.number().int().positive().max(500).nullable(),
    trackStock: z.boolean(),
    isDefault: z.literal(true),
    isActive: z.boolean(),
    displayOrder: z.number().int().min(0),
  })
  .partial();

export const addonSchema = z.object({
  groupName: z.string().trim().max(60).nullable().optional(),
  name: z.string().trim().min(1).max(80),
  price: nonNegativeMoney,
  dietType: dietType.default("VEG"),
  maxQuantity: z.number().int().min(1).max(20).default(1),
  isActive: z.boolean().default(true),
  displayOrder: z.number().int().min(0).optional(),
});

export const updateAddonSchema = patchOf(addonSchema);

export const imageSchema = z.object({
  url: httpsUrl,
  storageKey: z.string().trim().min(1).max(300),
  altText: z.string().trim().max(150).nullable().optional(),
  isPrimary: z.boolean().default(false),
  displayOrder: z.number().int().min(0).optional(),
});

export const updateImageSchema = z
  .object({ altText: z.string().trim().max(150).nullable(), isPrimary: z.literal(true), displayOrder: z.number().int().min(0) })
  .partial();

const productFields = {
  categoryId: z.uuid(),
  taxRateId: z.uuid().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  slug: slug.optional(),
  shortDescription: z.string().trim().max(200).nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  dietType: dietType.default("VEG"),
  hsnCode: z.string().trim().regex(/^\d{4,8}$/, "HSN/SAC code is 4 to 8 digits").nullable().optional(),
  kitchenStation: kitchenStation.optional(),
  prepTimeMinutes: z.number().int().min(0).max(24 * 60).default(15),
  isCustomCake: z.boolean().default(false),
  advanceOrderHours: z.number().int().min(0).max(24 * 30).default(0),
  isActive: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  isRecommended: z.boolean().default(false),
  availableOnline: z.boolean().default(true),
  availableInPos: z.boolean().default(true),
  maxQtyPerOrder: z.number().int().min(1).max(1000).nullable().optional(),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(20).default([]),
  displayOrder: z.number().int().min(0).optional(),
  metaTitle: z.string().trim().max(70).nullable().optional(),
  metaDescription: z.string().trim().max(160).nullable().optional(),
};

export const createProductSchema = z
  .object({
    ...productFields,
    variants: z.array(variantSchema).min(1, "Add at least one variant").max(30),
    addons: z.array(addonSchema).max(50).default([]),
    images: z.array(imageSchema).max(15).default([]),
  })
  .refine((p) => new Set(p.variants.map((v) => v.sku)).size === p.variants.length, {
    message: "SKUs must be unique",
    path: ["variants"],
  })
  .refine((p) => p.variants.filter((v) => v.isDefault).length <= 1, { message: "Only one default variant", path: ["variants"] });

export const updateProductSchema = patchOf(
  z.object({
    categoryId: productFields.categoryId,
    taxRateId: z.uuid().nullable(),
    name: productFields.name,
    slug,
    shortDescription: z.string().trim().max(200).nullable(),
    description: z.string().trim().max(5000).nullable(),
    dietType,
    hsnCode: z.string().trim().regex(/^\d{4,8}$/).nullable(),
    kitchenStation,
    prepTimeMinutes: z.number().int().min(0).max(24 * 60),
    isCustomCake: z.boolean(),
    advanceOrderHours: z.number().int().min(0).max(24 * 30),
    isActive: z.boolean(),
    isFeatured: z.boolean(),
    isRecommended: z.boolean(),
    availableOnline: z.boolean(),
    availableInPos: z.boolean(),
    maxQtyPerOrder: z.number().int().min(1).max(1000).nullable(),
    tags: productFields.tags,
    displayOrder: z.number().int().min(0),
    metaTitle: z.string().trim().max(70).nullable(),
    metaDescription: z.string().trim().max(160).nullable(),
  }),
);

export const toggleSchema = z.object({ isActive: z.boolean() });

export const availabilitySchema = z.object({
  branchId: z.uuid().optional(),
  /** "Sold out until" (e.g. end of today). NULL clears it. */
  outOfStockUntil: z.iso.datetime().nullable().optional(),
  rules: z
    .array(
      z
        .object({
          dayOfWeek: z.number().int().min(0).max(6).nullable().default(null),
          isAvailable: z.boolean().default(true),
          availableFrom: timeOfDay.nullable().optional(),
          availableTo: timeOfDay.nullable().optional(),
          dailyLimit: z.number().int().positive().max(100_000).nullable().optional(),
        })
        .refine((r) => (r.availableFrom == null) === (r.availableTo == null), {
          message: "Give both start and end time, or neither",
          path: ["availableTo"],
        }),
    )
    .max(8)
    .refine((rules) => new Set(rules.map((r) => r.dayOfWeek)).size === rules.length, "One rule per day"),
});

export const productQuerySchema = pagination.extend({
  category: slug.optional(),
  catalogType: catalogType.optional(),
  diet: dietType.optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  featured: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  recommended: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  customCake: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  tag: z.string().trim().toLowerCase().max(30).optional(),
  sort: z.enum(["relevance", "popular", "price", "-price", "new", "rating", "name"]).optional(),
});

export const adminProductQuerySchema = productQuerySchema.extend({
  status: z.enum(["active", "inactive", "all"]).default("all"),
  categoryId: z.uuid().optional(),
});

// ------------------------------------------------------- cake options, banners

export const cakeOptionSchema = z.object({
  type: z.enum(["FLAVOUR", "WEIGHT", "EGG_PREFERENCE", "SHAPE", "DESIGN"]),
  name: z.string().trim().min(1).max(60),
  value: z.string().trim().max(30).nullable().optional(),
  weightKg: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/).nullable().optional(),
  priceAdjustment: nonNegativeMoney.default("0"),
  pricePerKg: nonNegativeMoney.nullable().optional(),
  imageUrl: httpsUrl.nullable().optional(),
  isActive: z.boolean().default(true),
  displayOrder: z.number().int().min(0).optional(),
});

export const updateCakeOptionSchema = patchOf(cakeOptionSchema.omit({ type: true }));

export const bannerSchema = z
  .object({
    title: z.string().trim().min(2).max(80),
    subtitle: z.string().trim().max(160).nullable().optional(),
    imageUrl: httpsUrl,
    mobileImageUrl: httpsUrl.nullable().optional(),
    placement: z.enum(["HOME_HERO", "HOME_STRIP", "CATEGORY", "FESTIVAL"]).default("HOME_HERO"),
    linkType: z.enum(["PRODUCT", "CATEGORY", "COUPON", "URL"]).nullable().optional(),
    linkValue: z.string().trim().max(300).nullable().optional(),
    startsAt: z.iso.datetime().nullable().optional(),
    endsAt: z.iso.datetime().nullable().optional(),
    displayOrder: z.number().int().min(0).optional(),
    isActive: z.boolean().default(true),
  })
  .refine((b) => !b.startsAt || !b.endsAt || b.startsAt < b.endsAt, { message: "End must be after start", path: ["endsAt"] })
  .refine((b) => (b.linkType == null) === (b.linkValue == null), { message: "Give both link type and value", path: ["linkValue"] });

export const updateBannerSchema = z
  .object({
    title: z.string().trim().min(2).max(80),
    subtitle: z.string().trim().max(160).nullable(),
    imageUrl: httpsUrl,
    mobileImageUrl: httpsUrl.nullable(),
    placement: z.enum(["HOME_HERO", "HOME_STRIP", "CATEGORY", "FESTIVAL"]),
    linkType: z.enum(["PRODUCT", "CATEGORY", "COUPON", "URL"]).nullable(),
    linkValue: z.string().trim().max(300).nullable(),
    startsAt: z.iso.datetime().nullable(),
    endsAt: z.iso.datetime().nullable(),
    displayOrder: z.number().int().min(0),
    isActive: z.boolean(),
  })
  .partial();

// --------------------------------------------------------------- reviews, media

export const createReviewSchema = z.object({
  orderItemId: z.uuid(),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(100).nullable().optional(),
  comment: z.string().trim().max(2000).nullable().optional(),
  imageUrls: z.array(httpsUrl).max(5).default([]),
});

export const moderateReviewSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    adminReply: z.string().trim().max(1000).nullable(),
  })
  .partial()
  .refine((v) => v.status !== undefined || v.adminReply !== undefined, "Nothing to update");

export const uploadSignSchema = z.object({
  purpose: z.enum(["PRODUCT_IMAGE", "CATEGORY_IMAGE", "BANNER", "CAKE_OPTION", "CAKE_REFERENCE", "REVIEW_IMAGE", "AVATAR"]),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024, "Images must be 5 MB or smaller"),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type VariantInput = z.infer<typeof variantSchema>;
export type AddonInput = z.infer<typeof addonSchema>;
export type ImageInput = z.infer<typeof imageSchema>;
export type AvailabilityInput = z.infer<typeof availabilitySchema>;
export type ProductQuery = z.infer<typeof productQuerySchema>;
export type AdminProductQuery = z.infer<typeof adminProductQuerySchema>;
export type UploadSignInput = z.infer<typeof uploadSignSchema>;
