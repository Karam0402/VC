import { Injectable } from "@nestjs/common";
import type {
  CakeOption,
  CatalogType,
  KitchenStation,
  Prisma,
} from "@erp/database";
import {
  perKgFromVariant,
  priceOrder,
  quoteCustomCake,
  rupeesToPaise,
  type CakeOptionPrice,
  type PricingCoupon,
  type PricingLine,
  type PricingResult,
} from "@erp/shared-types";
import type { AddCartItemInput } from "@erp/validation";
import { PrismaService } from "../common/prisma.service";
import { availabilityFor } from "../catalog/product.presenter";
import { istDate, istDayOfWeek, istStartOfDay, addDays } from "./time";

/** A cart line as stored (cart_items row or an incoming request). */
export interface RawLine {
  id: string;
  productVariantId: string;
  quantity: number;
  addons: Array<{ addonId: string; quantity: number }>;
  cake: AddCartItemInput["cake"] | null;
  notes: string | null;
}

export interface LineIssue {
  itemId: string;
  code: string;
  message: string;
}

export interface CakeSnapshot {
  flavour: string;
  weightKg: string;
  isEggless: boolean;
  shape: string;
  design: string | null;
  messageOnCake: string | null;
  referenceImageUrl: string | null;
  instructions: string | null;
  selectedOptions: Array<{
    optionId: string;
    type: string;
    name: string;
    charge: string;
  }>;
  customizationCharge: number; // paise, per unit
}

/** Everything needed to show a line and to snapshot it into order_items. */
export interface ResolvedLine {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  imageUrl: string | null;
  categoryId: string;
  catalogType: CatalogType;
  kitchenStation: KitchenStation;
  dietType: string;
  variantId: string;
  variantName: string;
  sku: string;
  hsnCode: string | null;
  taxRatePercent: number;
  costPrice: number | null;
  prepTimeMinutes: number;
  advanceOrderHours: number;
  quantity: number;
  unitPrice: number; // paise
  addons: Array<{
    addonId: string;
    name: string;
    unitPrice: number;
    quantity: number;
  }>;
  addonsTotal: number; // per unit, paise
  cake: CakeSnapshot | null;
  notes: string | null;
}

const variantInclude = {
  product: {
    include: {
      category: { select: { id: true, isActive: true, deletedAt: true } },
      taxRate: { select: { rate: true, isActive: true } },
      images: {
        orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }],
        take: 1,
      },
      addons: { where: { deletedAt: null } },
      availability: true,
      variants: {
        where: { deletedAt: null, isActive: true },
        select: { id: true },
      },
    },
  },
} satisfies Prisma.ProductVariantInclude;

type VariantRow = Prisma.ProductVariantGetPayload<{
  include: typeof variantInclude;
}>;

const p = (d: { toFixed(n: number): string }) => rupeesToPaise(d.toFixed(2));

/**
 * Turns cart lines into priced, validated lines using current catalogue data.
 * Prices always come from the database, never from the client.
 */
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `channel: "POS"` checks the counter flag instead of the online one, and skips sold-out and serving-hour
   * rules: at the counter the item is in front of the cashier.
   */
  async resolve(
    raw: RawLine[],
    branchId: string,
    now = new Date(),
    channel: "ONLINE" | "POS" = "ONLINE",
  ): Promise<{ lines: ResolvedLine[]; issues: LineIssue[] }> {
    const variantIds = [...new Set(raw.map((r) => r.productVariantId))];
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: variantInclude,
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    const optionIds = raw.flatMap((r) =>
      r.cake
        ? [
            r.cake.flavourId,
            r.cake.weightId,
            r.cake.eggPreferenceId,
            r.cake.shapeId,
            r.cake.designId,
          ].filter((x): x is string => !!x)
        : [],
    );
    const options = optionIds.length
      ? await this.prisma.cakeOption.findMany({
          where: { id: { in: optionIds } },
        })
      : [];
    const optionById = new Map(options.map((o) => [o.id, o]));

    const lines: ResolvedLine[] = [];
    const issues: LineIssue[] = [];
    for (const r of raw) {
      const v = byId.get(r.productVariantId);
      const problem = (code: string, message: string) =>
        issues.push({ itemId: r.id, code, message });
      if (
        !v ||
        v.deletedAt ||
        !v.isActive ||
        v.product.deletedAt ||
        !v.product.isActive ||
        v.product.category.deletedAt ||
        !v.product.category.isActive
      ) {
        problem(
          "UNAVAILABLE",
          `${v?.product.name ?? "This item"} is no longer on the menu`,
        );
        continue;
      }
      const product = v.product;
      const availability = availabilityFor(product, branchId, now, channel);
      if (!availability.available && channel === "POS") {
        if (
          availability.reason === "INACTIVE" ||
          availability.reason === "CHANNEL_DISABLED"
        )
          problem(
            "UNAVAILABLE",
            `${product.name} is ${availability.reason === "INACTIVE" ? "turned off" : "not sold at the counter"}`,
          );
      } else if (!availability.available) {
        const why = {
          SOLD_OUT: "sold out",
          NOT_TODAY: "not available today",
          OUTSIDE_HOURS: "not available at this time",
          INACTIVE: "no longer on the menu",
          CHANNEL_DISABLED: "not sold online",
        }[availability.reason];
        // Temporary reasons (sold out, outside hours) may clear by the scheduled time; the rest never will.
        const temporary =
          availability.reason === "SOLD_OUT" ||
          availability.reason === "NOT_TODAY" ||
          availability.reason === "OUTSIDE_HOURS";
        problem(
          temporary ? "UNAVAILABLE_NOW" : "UNAVAILABLE",
          `${product.name} is ${why}`,
        );
      }

      const addons: ResolvedLine["addons"] = [];
      for (const a of r.addons) {
        const addon = product.addons.find((x) => x.id === a.addonId);
        if (!addon || !addon.isActive) {
          problem(
            "ADDON_UNAVAILABLE",
            `An add-on for ${product.name} is no longer available`,
          );
          continue;
        }
        if (a.quantity > addon.maxQuantity)
          problem("ADDON_LIMIT", `${addon.name}: at most ${addon.maxQuantity}`);
        addons.push({
          addonId: addon.id,
          name: addon.name,
          unitPrice: p(addon.price),
          quantity: a.quantity,
        });
      }

      let unitPrice = p(v.sellingPrice);
      let cake: CakeSnapshot | null = null;
      if (r.cake) {
        if (!product.isCustomCake) {
          problem("NOT_CUSTOMISABLE", `${product.name} can't be customised`);
        } else {
          const pick = (
            id: string | undefined,
            type: CakeOption["type"],
          ): CakeOption | null => {
            if (!id) return null;
            const o = optionById.get(id);
            if (!o || !o.isActive || o.type !== type) {
              problem(
                "CAKE_OPTION_UNAVAILABLE",
                `A cake option you chose is no longer available`,
              );
              return null;
            }
            return o;
          };
          const flavour = pick(r.cake.flavourId, "FLAVOUR");
          const weight = pick(r.cake.weightId, "WEIGHT");
          const egg = pick(r.cake.eggPreferenceId, "EGG_PREFERENCE");
          const shape = pick(r.cake.shapeId, "SHAPE");
          const design = pick(r.cake.designId, "DESIGN");
          if (flavour && weight) {
            const toPrice = (o: CakeOption): CakeOptionPrice => ({
              id: o.id,
              type: o.type,
              name: o.name,
              priceAdjustment: o.priceAdjustment.toFixed(2),
              pricePerKg: o.pricePerKg?.toFixed(2) ?? null,
              weightKg: o.weightKg?.toFixed(2) ?? null,
            });
            try {
              const quote = quoteCustomCake(
                {
                  flavour: toPrice(flavour),
                  weight: toPrice(weight),
                  eggPreference: egg && toPrice(egg),
                  shape: shape && toPrice(shape),
                  design: design && toPrice(design),
                },
                perKgFromVariant(v.sellingPrice.toFixed(2), v.weightGrams),
              );
              unitPrice = quote.base;
              cake = {
                flavour: flavour.name,
                weightKg: quote.weightKg,
                isEggless: egg?.value === "EGGLESS",
                shape: shape?.name ?? "Round",
                design: design?.name ?? null,
                messageOnCake: r.cake.messageOnCake ?? null,
                referenceImageUrl: r.cake.referenceImageUrl ?? null,
                instructions: r.cake.instructions ?? null,
                selectedOptions: [flavour, weight, egg, shape, design]
                  .filter((o): o is CakeOption => !!o)
                  .map((o) => ({
                    optionId: o.id,
                    type: o.type,
                    name: o.name,
                    charge: o.priceAdjustment.toFixed(2),
                  })),
                customizationCharge: quote.customizationCharge,
              };
            } catch {
              problem(
                "CAKE_PRICE_MISSING",
                `${flavour.name} cakes can't be priced right now. Please choose another flavour.`,
              );
            }
          } else if (!issues.some((i) => i.itemId === r.id)) {
            problem(
              "CAKE_INCOMPLETE",
              "Choose a flavour and weight for your cake",
            );
          }
        }
      }

      lines.push({
        id: r.id,
        productId: product.id,
        productName: product.name,
        productSlug: product.slug,
        imageUrl: product.images[0]?.url ?? null,
        categoryId: product.categoryId,
        catalogType: product.catalogType,
        kitchenStation: product.kitchenStation,
        dietType: product.dietType,
        variantId: v.id,
        variantName: v.name,
        sku: v.sku,
        hsnCode: product.hsnCode,
        taxRatePercent: product.taxRate?.isActive
          ? Number(product.taxRate.rate)
          : 0,
        costPrice: v.costPrice ? p(v.costPrice) : null,
        prepTimeMinutes: product.prepTimeMinutes,
        advanceOrderHours: product.advanceOrderHours,
        quantity: r.quantity,
        unitPrice,
        addons,
        addonsTotal: addons.reduce((s, a) => s + a.unitPrice * a.quantity, 0),
        cake,
        notes: r.notes,
      });
    }

    // Per-order quantity limit, counted across lines of the same product.
    const perProduct = new Map<string, number>();
    for (const l of lines)
      perProduct.set(
        l.productId,
        (perProduct.get(l.productId) ?? 0) + l.quantity,
      );
    for (const v of variants) {
      const max = v.product.maxQtyPerOrder;
      const qty = perProduct.get(v.productId) ?? 0;
      if (max && qty > max) {
        for (const l of lines.filter((x) => x.productId === v.productId))
          issues.push({
            itemId: l.id,
            code: "QTY_LIMIT",
            message: `${v.product.name}: at most ${max} per order`,
          });
        perProduct.delete(v.productId);
      }
    }
    return { lines, issues };
  }

  /** Daily production limits (product_availability.daily_limit) for the IST day of `forDate`. */
  async dailyLimitIssues(
    lines: ResolvedLine[],
    branchId: string,
    forDate: string = istDate(),
  ): Promise<LineIssue[]> {
    const productIds = [...new Set(lines.map((l) => l.productId))];
    if (!productIds.length) return [];
    const day = istDayOfWeek(forDate);
    const limits = await this.prisma.productAvailability.findMany({
      where: {
        branchId,
        productId: { in: productIds },
        dailyLimit: { not: null },
        OR: [{ dayOfWeek: day }, { dayOfWeek: null }],
      },
    });
    if (!limits.length) return [];
    const limitFor = new Map<string, number>();
    for (const l of limits.sort(
      (a, b) => (a.dayOfWeek === null ? 1 : 0) - (b.dayOfWeek === null ? 1 : 0),
    ))
      if (!limitFor.has(l.productId)) limitFor.set(l.productId, l.dailyLimit!);
    const sold = await this.prisma.orderItem.groupBy({
      by: ["productVariantId"],
      where: {
        productVariant: { productId: { in: [...limitFor.keys()] } },
        order: {
          branchId,
          status: { not: "CANCELLED" },
          OR: [
            {
              scheduledFor: {
                gte: istStartOfDay(forDate),
                lt: istStartOfDay(addDays(forDate, 1)),
              },
            },
            {
              scheduledFor: null,
              createdAt: {
                gte: istStartOfDay(forDate),
                lt: istStartOfDay(addDays(forDate, 1)),
              },
            },
          ],
        },
      },
      _sum: { quantity: true },
    });
    const variantProduct = new Map(
      lines.map((l) => [l.variantId, l.productId]),
    );
    const extraVariants = sold
      .filter((s) => !variantProduct.has(s.productVariantId))
      .map((s) => s.productVariantId);
    if (extraVariants.length) {
      for (const v of await this.prisma.productVariant.findMany({
        where: { id: { in: extraVariants } },
        select: { id: true, productId: true },
      }))
        variantProduct.set(v.id, v.productId);
    }
    const soldByProduct = new Map<string, number>();
    for (const s of sold) {
      const pid = variantProduct.get(s.productVariantId)!;
      soldByProduct.set(
        pid,
        (soldByProduct.get(pid) ?? 0) + (s._sum.quantity ?? 0),
      );
    }
    const issues: LineIssue[] = [];
    for (const [productId, limit] of limitFor) {
      const wanted = lines
        .filter((l) => l.productId === productId)
        .reduce((s, l) => s + l.quantity, 0);
      const left = Math.max(0, limit - (soldByProduct.get(productId) ?? 0));
      if (wanted > left) {
        const line = lines.find((l) => l.productId === productId)!;
        issues.push({
          itemId: line.id,
          code: "DAILY_LIMIT",
          message: left
            ? `Only ${left} ${line.productName} left for that day`
            : `${line.productName} is sold out for that day`,
        });
      }
    }
    return issues;
  }

  price(
    lines: ResolvedLine[],
    opts: {
      pricesIncludeTax: boolean;
      intraState: boolean;
      coupon?: PricingCoupon | null;
      manualDiscount?: number;
      loyalty?: { points: number; pointValue: number; balance: number } | null;
      deliveryCharge?: number;
      slotCharge?: number;
    },
  ): PricingResult {
    const pricingLines: PricingLine[] = lines.map((l) => ({
      key: l.id,
      productId: l.productId,
      categoryId: l.categoryId,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      addonsTotal: l.addonsTotal,
      customizationCharge: l.cake?.customizationCharge ?? 0,
      taxRatePercent: l.taxRatePercent,
    }));
    return priceOrder({ lines: pricingLines, ...opts });
  }
}
