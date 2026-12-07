/**
 * Custom cake pricing, shared by the cake builder screens (live estimate) and the API
 * (the price actually charged). All amounts are paise.
 *
 *   base   = per-kg rate × weight     (rate: the flavour's pricePerKg, else the product's own per-kg price)
 *   extras = Σ flat priceAdjustment of every chosen option (flavour, weight, egg preference, shape, design)
 *   price  = base + extras
 */
import { type Paise, rupeesToPaise } from "./money";

export type CakeOptionKind = "FLAVOUR" | "WEIGHT" | "EGG_PREFERENCE" | "SHAPE" | "DESIGN";

export interface CakeOptionPrice {
  id: string;
  type: CakeOptionKind;
  name: string;
  /** Rupees with 2 decimals. */
  priceAdjustment: string;
  pricePerKg?: string | null;
  weightKg?: string | null;
}

export interface CakeSelection {
  flavour: CakeOptionPrice;
  weight: CakeOptionPrice;
  eggPreference?: CakeOptionPrice | null;
  shape?: CakeOptionPrice | null;
  design?: CakeOptionPrice | null;
}

export interface CakeQuote {
  weightKg: string;
  ratePerKg: Paise;
  base: Paise;
  extras: Array<{ optionId: string; type: CakeOptionKind; name: string; charge: Paise }>;
  customizationCharge: Paise;
  total: Paise;
}

/** Product's per-kg rate from a variant: "₹499 for 500 g" → ₹998/kg. */
export function perKgFromVariant(sellingPrice: string, weightGrams: number | null | undefined): Paise | null {
  if (!weightGrams || weightGrams <= 0) return null;
  return Math.round((rupeesToPaise(sellingPrice) * 1000) / weightGrams);
}

export function quoteCustomCake(sel: CakeSelection, fallbackPerKg: Paise | null): CakeQuote {
  if (sel.flavour.type !== "FLAVOUR") throw new Error("flavour must be a FLAVOUR option");
  if (sel.weight.type !== "WEIGHT" || !sel.weight.weightKg) throw new Error("weight must be a WEIGHT option with weightKg");
  const ratePerKg = sel.flavour.pricePerKg ? rupeesToPaise(sel.flavour.pricePerKg) : fallbackPerKg;
  if (ratePerKg === null) throw new Error("No per-kg price for this flavour");
  // weight × rate with weight in hundredths of a kg to stay in integers.
  const centiKg = rupeesToPaise(sel.weight.weightKg);
  const base = Math.round((ratePerKg * centiKg) / 100);
  const extras = [sel.flavour, sel.weight, sel.eggPreference, sel.shape, sel.design]
    .filter((o): o is CakeOptionPrice => !!o)
    .map((o) => ({ optionId: o.id, type: o.type, name: o.name, charge: rupeesToPaise(o.priceAdjustment) }))
    .filter((e) => e.charge !== 0);
  const customizationCharge = extras.reduce((s, e) => s + e.charge, 0);
  return { weightKg: sel.weight.weightKg, ratePerKg, base, extras, customizationCharge, total: base + customizationCharge };
}
