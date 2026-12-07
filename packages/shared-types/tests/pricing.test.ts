import { describe, expect, it } from "vitest";
import {
  allocate,
  deliveryCharge,
  haversineKm,
  pointsEarned,
  priceOrder,
  type PricingLine,
} from "../src";

const line = (
  key: string,
  unitPrice: number,
  quantity = 1,
  extra: Partial<PricingLine> = {},
): PricingLine => ({
  key,
  productId: `p-${key}`,
  categoryId: "cakes",
  quantity,
  unitPrice,
  addonsTotal: 0,
  customizationCharge: 0,
  taxRatePercent: 5,
  ...extra,
});

describe("allocate", () => {
  it("splits exactly, in proportion", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1000, [3000, 0, 7000])).toEqual([300, 0, 700]);
    expect(allocate(0, [5, 5])).toEqual([0, 0]);
  });
});

describe("priceOrder", () => {
  it("prices GST-inclusive lines with CGST/SGST and rounds the bill", () => {
    const r = priceOrder({
      lines: [
        line("cake", 59_900),
        line("tea", 3_000, 3, { taxRatePercent: 5 }),
      ],
      pricesIncludeTax: true,
      intraState: true,
      deliveryCharge: 4_000,
    });
    expect(r.subtotal).toBe(68_900);
    expect(r.taxTotal).toBe(r.cgst + r.sgst);
    expect(r.cgst).toBe(r.sgst);
    expect(r.taxable + r.taxTotal).toBe(68_900); // inclusive: tax is inside the price
    expect(r.grandTotal).toBe(72_900);
    expect(r.roundOff).toBe(0);
  });

  it("adds GST on top for exclusive prices and uses IGST between states", () => {
    const r = priceOrder({
      lines: [line("a", 10_000)],
      pricesIncludeTax: false,
      intraState: false,
    });
    expect(r).toMatchObject({
      taxable: 10_000,
      igst: 500,
      cgst: 0,
      grandTotal: 10_500,
    });
  });

  it("applies a category coupon only to matching lines, before tax", () => {
    const r = priceOrder({
      lines: [
        line("cake", 100_000),
        line("tea", 10_000, 1, { categoryId: "drinks" }),
      ],
      pricesIncludeTax: true,
      intraState: true,
      coupon: {
        code: "CAKE10",
        scope: "CATEGORY",
        categoryIds: ["cakes"],
        discountType: "PERCENTAGE",
        discountValue: 10,
        maxDiscount: 5_000,
        minOrderValue: 50_000,
      },
    });
    expect(r.couponDiscount).toBe(5_000); // 10% capped at ₹50
    expect(r.lines[0]!.couponDiscount).toBe(5_000);
    expect(r.lines[1]!.couponDiscount).toBe(0);
    expect(r.grandTotal).toBe(105_000);
  });

  it("explains why a coupon gives nothing", () => {
    const r = priceOrder({
      lines: [line("a", 20_000)],
      pricesIncludeTax: true,
      intraState: true,
      coupon: {
        code: "BIG",
        scope: "ORDER",
        discountType: "FIXED",
        discountValue: 10_000,
        minOrderValue: 50_000,
      },
    });
    expect(r.couponDiscount).toBe(0);
    expect(r.couponMessage).toMatch(/300\.00 more/);
  });

  it("caps loyalty points at half the order and at the balance", () => {
    const base = {
      lines: [line("a", 40_000)],
      pricesIncludeTax: true,
      intraState: true,
    };
    expect(
      priceOrder({
        ...base,
        loyalty: { points: 10_000, pointValue: 100, balance: 10_000 },
      }).loyaltyPointsRedeemed,
    ).toBe(200); // ₹200 = 50% of ₹400
    const r = priceOrder({
      ...base,
      loyalty: { points: 500, pointValue: 100, balance: 50 },
    });
    expect(r.loyaltyPointsRedeemed).toBe(50);
    expect(r.loyaltyDiscount).toBe(5_000);
    expect(r.grandTotal).toBe(35_000);
  });

  it("counts add-ons and cake customisation per unit", () => {
    const r = priceOrder({
      lines: [
        line("cake", 90_000, 2, {
          addonsTotal: 2_000,
          customizationCharge: 25_000,
        }),
      ],
      pricesIncludeTax: true,
      intraState: true,
    });
    expect(r.subtotal).toBe(234_000);
    expect(r.customizationCharge).toBe(50_000);
  });

  it("rounds to the nearest rupee and keeps the round-off", () => {
    const r = priceOrder({
      lines: [line("a", 10_049)],
      pricesIncludeTax: true,
      intraState: true,
    });
    expect(r.grandTotal).toBe(10_000);
    expect(r.roundOff).toBe(-49);
  });
});

describe("deliveryCharge", () => {
  const rules = [
    { maxDistanceKm: 3, charge: 3_000, minOrderValue: 0 },
    { maxDistanceKm: 7, charge: 6_000, minOrderValue: 30_000 },
  ];
  it("picks the first slab that covers the distance", () => {
    expect(
      deliveryCharge({
        distanceKm: 2.1,
        orderValue: 20_000,
        radiusKm: 7,
        rules,
        freeDeliveryAbove: null,
      }),
    ).toMatchObject({ deliverable: true, charge: 3_000 });
    expect(
      deliveryCharge({
        distanceKm: 5,
        orderValue: 40_000,
        radiusKm: 7,
        rules,
        freeDeliveryAbove: null,
      }),
    ).toMatchObject({ deliverable: true, charge: 6_000 });
  });
  it("enforces radius, slab minimums and free delivery", () => {
    expect(
      deliveryCharge({
        distanceKm: 8,
        orderValue: 40_000,
        radiusKm: 7,
        rules,
        freeDeliveryAbove: null,
      }),
    ).toMatchObject({ deliverable: false, reason: "OUT_OF_RANGE" });
    expect(
      deliveryCharge({
        distanceKm: 5,
        orderValue: 20_000,
        radiusKm: 7,
        rules,
        freeDeliveryAbove: null,
      }),
    ).toMatchObject({ deliverable: false, reason: "BELOW_MINIMUM" });
    expect(
      deliveryCharge({
        distanceKm: 5,
        orderValue: 100_000,
        radiusKm: 7,
        rules,
        freeDeliveryAbove: 99_900,
      }),
    ).toMatchObject({ deliverable: true, charge: 0, freeDelivery: true });
  });
});

describe("helpers", () => {
  it("measures straight-line distance", () => {
    const d = haversineKm(
      { lat: 18.5204, lng: 73.8567 },
      { lat: 18.5314, lng: 73.8446 },
    ); // Pune, ~1.8 km
    expect(d).toBeGreaterThan(1.5);
    expect(d).toBeLessThan(2.1);
  });
  it("earns whole points", () => {
    expect(pointsEarned(149_900, 0.1)).toBe(149);
    expect(pointsEarned(149_900, 0)).toBe(0);
  });
});

describe("counter (manual) discount", () => {
  const lines = [
    {
      key: "a",
      productId: "p1",
      categoryId: "c1",
      quantity: 2,
      unitPrice: 30000,
      addonsTotal: 0,
      customizationCharge: 0,
      taxRatePercent: 5,
    },
    {
      key: "b",
      productId: "p2",
      categoryId: "c1",
      quantity: 1,
      unitPrice: 10000,
      addonsTotal: 0,
      customizationCharge: 0,
      taxRatePercent: 18,
    },
  ];

  it("comes after the coupon, is spread across lines, and GST is on what's left", () => {
    const r = priceOrder({
      lines,
      pricesIncludeTax: true,
      intraState: true,
      coupon: {
        code: "X",
        scope: "ORDER",
        discountType: "FIXED",
        discountValue: 10000,
        maxDiscount: null,
        minOrderValue: 0,
      },
      manualDiscount: 6000,
    });
    expect(r.couponDiscount).toBe(10000);
    expect(r.manualDiscount).toBe(6000);
    expect(r.lines.map((l) => l.manualDiscount)).toEqual([5143, 857]); // in proportion to what is left after the coupon
    expect(r.lines.reduce((s, l) => s + l.manualDiscount, 0)).toBe(6000);
    expect(r.grandTotal).toBe(70000 - 10000 - 6000);
  });

  it("can't take the bill below zero", () => {
    const r = priceOrder({
      lines,
      pricesIncludeTax: true,
      intraState: true,
      manualDiscount: 999999,
    });
    expect(r.manualDiscount).toBe(70000);
    expect(r.grandTotal).toBe(0);
  });
});
