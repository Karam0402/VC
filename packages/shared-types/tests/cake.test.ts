import { describe, expect, it } from "vitest";
import { perKgFromVariant, quoteCustomCake, type CakeOptionPrice } from "../src";

const opt = (type: CakeOptionPrice["type"], name: string, extra: Partial<CakeOptionPrice> = {}): CakeOptionPrice => ({
  id: name, type, name, priceAdjustment: "0.00", ...extra,
});

describe("custom cake pricing", () => {
  it("multiplies the flavour rate by weight and adds flat extras", () => {
    const q = quoteCustomCake(
      {
        flavour: opt("FLAVOUR", "Truffle", { pricePerKg: "900.00" }),
        weight: opt("WEIGHT", "1.5 kg", { weightKg: "1.50" }),
        eggPreference: opt("EGG_PREFERENCE", "Eggless", { priceAdjustment: "50.00" }),
        shape: opt("SHAPE", "Heart", { priceAdjustment: "100.00" }),
        design: opt("DESIGN", "Photo Cake", { priceAdjustment: "250.00" }),
      },
      null,
    );
    expect(q.base).toBe(135_000);
    expect(q.customizationCharge).toBe(40_000);
    expect(q.total).toBe(175_000);
    expect(q.extras.map((e) => e.name)).toEqual(["Eggless", "Heart", "Photo Cake"]);
  });

  it("falls back to the product's per-kg price", () => {
    const perKg = perKgFromVariant("499.00", 500);
    expect(perKg).toBe(99_800);
    const q = quoteCustomCake({ flavour: opt("FLAVOUR", "Vanilla"), weight: opt("WEIGHT", "0.5 kg", { weightKg: "0.5" }) }, perKg);
    expect(q.total).toBe(49_900);
    expect(() => quoteCustomCake({ flavour: opt("FLAVOUR", "Vanilla"), weight: opt("WEIGHT", "1 kg", { weightKg: "1" }) }, null)).toThrow(/per-kg/);
  });
});
