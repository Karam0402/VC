/**
 * Money is handled as integer paise in business logic and as DECIMAL(12,2) in
 * the database. Never use floating point rupees for arithmetic.
 */
export type Paise = number;

export function rupeesToPaise(rupees: string | number): Paise {
  const s = typeof rupees === "number" ? rupees.toFixed(2) : rupees.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid rupee amount: ${rupees}`);
  const negative = s.startsWith("-");
  const [whole, frac = ""] = s.replace("-", "").split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return negative ? -paise : paise;
}

export function paiseToRupees(paise: Paise): string {
  if (!Number.isInteger(paise)) throw new Error(`Paise must be an integer: ${paise}`);
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Round half away from zero to the nearest paisa. */
function roundPaise(value: number): Paise {
  return Math.sign(value) * Math.round(Math.abs(value));
}

export interface GstBreakup {
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  totalTax: Paise;
  total: Paise;
}

/**
 * Split a line amount into taxable value and GST.
 *  - intraState (shop state == place of supply): CGST + SGST, each half the rate.
 *  - interState: IGST at the full rate.
 *  - inclusive: `amount` already includes tax (typical retail MRP pricing).
 * CGST and SGST are computed so that they are always equal (required on invoices);
 * any odd paisa stays in the taxable value.
 */
export function computeGst(
  amount: Paise,
  ratePercent: number,
  opts: { inclusive: boolean; intraState: boolean },
): GstBreakup {
  if (!Number.isInteger(amount)) throw new Error("amount must be integer paise");
  if (ratePercent < 0 || ratePercent > 100) throw new Error("invalid GST rate");
  if (ratePercent === 0) {
    return { taxable: amount, cgst: 0, sgst: 0, igst: 0, totalTax: 0, total: amount };
  }
  if (opts.inclusive) {
    const total = amount;
    let totalTax = roundPaise((total * ratePercent) / (100 + ratePercent));
    if (opts.intraState) {
      const half = roundPaise(totalTax / 2);
      totalTax = half * 2;
      return { taxable: total - totalTax, cgst: half, sgst: half, igst: 0, totalTax, total };
    }
    return { taxable: total - totalTax, cgst: 0, sgst: 0, igst: totalTax, totalTax, total };
  }
  const taxable = amount;
  if (opts.intraState) {
    const half = roundPaise((taxable * ratePercent) / 200);
    return { taxable, cgst: half, sgst: half, igst: 0, totalTax: half * 2, total: taxable + half * 2 };
  }
  const igst = roundPaise((taxable * ratePercent) / 100);
  return { taxable, cgst: 0, sgst: 0, igst, totalTax: igst, total: taxable + igst };
}

/** Round a bill to the nearest rupee, returning the round-off adjustment. */
export function roundBill(total: Paise): { rounded: Paise; roundOff: Paise } {
  const rounded = Math.round(total / 100) * 100;
  return { rounded, roundOff: rounded - total };
}

export interface CouponRule {
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: Paise | number; // paise for FIXED, percent for PERCENTAGE
  maxDiscount?: Paise | null;
  minOrderValue: Paise;
}

/** Discount for an eligible amount; 0 when the minimum order value is not met. */
export function couponDiscount(eligibleAmount: Paise, rule: CouponRule): Paise {
  if (eligibleAmount < rule.minOrderValue) return 0;
  let discount =
    rule.discountType === "PERCENTAGE"
      ? roundPaise((eligibleAmount * rule.discountValue) / 100)
      : rule.discountValue;
  if (rule.maxDiscount != null) discount = Math.min(discount, rule.maxDiscount);
  return Math.max(0, Math.min(discount, eligibleAmount));
}
