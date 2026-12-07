import type { Prisma } from "@erp/database";
import { type AvailabilityResult, checkAvailability } from "@erp/shared-types";
import { money } from "../common/format";

export const productListInclude = {
  category: { select: { id: true, name: true, slug: true } },
  images: {
    orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }],
    take: 1,
  },
  variants: {
    where: { deletedAt: null, isActive: true },
    orderBy: [{ isDefault: "desc" }, { displayOrder: "asc" }],
  },
} satisfies Prisma.ProductInclude;

export const productDetailInclude = {
  category: { select: { id: true, name: true, slug: true, parentId: true } },
  taxRate: { select: { id: true, name: true, rate: true } },
  images: { orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }] },
  variants: {
    where: { deletedAt: null },
    orderBy: [{ isDefault: "desc" }, { displayOrder: "asc" }],
  },
  addons: {
    where: { deletedAt: null },
    orderBy: [{ groupName: "asc" }, { displayOrder: "asc" }],
  },
  availability: true,
} satisfies Prisma.ProductInclude;

type ListRow = Prisma.ProductGetPayload<{ include: typeof productListInclude }>;
type DetailRow = Prisma.ProductGetPayload<{
  include: typeof productDetailInclude;
}>;
type VariantRow = DetailRow["variants"][number];

export function presentVariant(v: VariantRow, opts: { admin: boolean }) {
  const mrp = Number(v.mrp);
  const selling = Number(v.sellingPrice);
  return {
    id: v.id,
    name: v.name,
    sku: v.sku,
    barcode: v.barcode,
    mrp: money(v.mrp),
    sellingPrice: money(v.sellingPrice),
    discountPercent: mrp > 0 ? Math.round(((mrp - selling) / mrp) * 100) : 0,
    weightGrams: v.weightGrams,
    servesPeople: v.servesPeople,
    isDefault: v.isDefault,
    isActive: v.isActive,
    ...(opts.admin
      ? {
          costPrice: money(v.costPrice),
          trackStock: v.trackStock,
          displayOrder: v.displayOrder,
        }
      : {}),
  };
}

export function availabilityFor(
  product: {
    isActive: boolean;
    availableOnline: boolean;
    availableInPos?: boolean;
    availability: DetailRow["availability"];
  },
  branchId: string | null,
  now = new Date(),
  channel: "ONLINE" | "POS" = "ONLINE",
): AvailabilityResult {
  const rows = branchId
    ? product.availability.filter((a) => a.branchId === branchId)
    : [];
  const soldOut = rows
    .map((r) => r.outOfStockUntil)
    .filter((d): d is Date => d !== null)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  return checkAvailability({
    isActive: product.isActive,
    channelEnabled:
      channel === "POS"
        ? (product.availableInPos ?? true)
        : product.availableOnline,
    rules: rows.map((r) => ({
      dayOfWeek: r.dayOfWeek,
      isAvailable: r.isAvailable,
      availableFrom: r.availableFrom,
      availableTo: r.availableTo,
    })),
    outOfStockUntil: soldOut ?? null,
    now,
  });
}

export function presentListItem(p: ListRow) {
  const prices = p.variants.map((v) => Number(v.sellingPrice));
  const def = p.variants[0];
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    catalogType: p.catalogType,
    dietType: p.dietType,
    shortDescription: p.shortDescription,
    category: p.category,
    imageUrl: p.images[0]?.url ?? null,
    priceFrom: prices.length ? Math.min(...prices).toFixed(2) : null,
    mrp: money(def?.mrp),
    sellingPrice: money(def?.sellingPrice),
    defaultVariantId: def?.id ?? null,
    variantCount: p.variants.length,
    isCustomCake: p.isCustomCake,
    prepTimeMinutes: p.prepTimeMinutes,
    isFeatured: p.isFeatured,
    isRecommended: p.isRecommended,
    rating: { average: Number(p.ratingAverage), count: p.ratingCount },
    tags: p.tags,
  };
}

export function presentDetail(
  p: DetailRow,
  opts: { admin: boolean; branchId: string | null },
) {
  const availability = availabilityFor(p, opts.branchId);
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    catalogType: p.catalogType,
    category: p.category,
    shortDescription: p.shortDescription,
    description: p.description,
    dietType: p.dietType,
    hsnCode: p.hsnCode,
    taxRate: p.taxRate
      ? { ...p.taxRate, rate: p.taxRate.rate.toFixed(2) }
      : null,
    kitchenStation: p.kitchenStation,
    prepTimeMinutes: p.prepTimeMinutes,
    isCustomCake: p.isCustomCake,
    advanceOrderHours: p.advanceOrderHours,
    maxQtyPerOrder: p.maxQtyPerOrder,
    tags: p.tags,
    isFeatured: p.isFeatured,
    isRecommended: p.isRecommended,
    rating: { average: Number(p.ratingAverage), count: p.ratingCount },
    images: p.images.map((i) => ({
      id: i.id,
      url: i.url,
      altText: i.altText,
      isPrimary: i.isPrimary,
      displayOrder: i.displayOrder,
      ...(opts.admin ? { storageKey: i.storageKey } : {}),
    })),
    variants: p.variants
      .filter((v) => opts.admin || v.isActive)
      .map((v) => presentVariant(v, opts)),
    addons: p.addons
      .filter((a) => opts.admin || a.isActive)
      .map((a) => ({
        id: a.id,
        groupName: a.groupName,
        name: a.name,
        price: money(a.price),
        dietType: a.dietType,
        maxQuantity: a.maxQuantity,
        isActive: a.isActive,
      })),
    availability,
    metaTitle: p.metaTitle,
    metaDescription: p.metaDescription,
    ...(opts.admin
      ? {
          isActive: p.isActive,
          availableOnline: p.availableOnline,
          availableInPos: p.availableInPos,
          displayOrder: p.displayOrder,
          totalSold: p.totalSold,
          availabilityRules: p.availability,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        }
      : {}),
  };
}
