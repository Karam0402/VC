import { describe, expect, it } from "vitest";
import { computeGst, couponDiscount, paiseToRupees, roundBill, rupeesToPaise } from "../src/money";

describe("rupee/paise conversion", () => {
  it("converts without floating point error", () => {
    expect(rupeesToPaise("0.1")).toBe(10);
    expect(rupeesToPaise("199.99")).toBe(19999);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
    expect(rupeesToPaise("-5.5")).toBe(-550);
    expect(paiseToRupees(19999)).toBe("199.99");
    expect(paiseToRupees(-550)).toBe("-5.50");
  });

  it("rejects malformed amounts", () => {
    expect(() => rupeesToPaise("1.234")).toThrow();
    expect(() => rupeesToPaise("abc")).toThrow();
  });
});

describe("GST computation", () => {
  it("splits inclusive 5% intra-state into equal CGST and SGST", () => {
    const r = computeGst(10500, 5, { inclusive: true, intraState: true });
    expect(r).toEqual({ taxable: 10000, cgst: 250, sgst: 250, igst: 0, totalTax: 500, total: 10500 });
  });

  it("keeps CGST equal to SGST even with an odd paisa", () => {
    const r = computeGst(9999, 5, { inclusive: true, intraState: true });
    expect(r.cgst).toBe(r.sgst);
    expect(r.taxable + r.totalTax).toBe(9999);
  });

  it("charges IGST for inter-state exclusive pricing", () => {
    const r = computeGst(10000, 18, { inclusive: false, intraState: false });
    expect(r).toEqual({ taxable: 10000, cgst: 0, sgst: 0, igst: 1800, totalTax: 1800, total: 11800 });
  });

  it("handles zero-rated items (e.g. fresh bread)", () => {
    expect(computeGst(4000, 0, { inclusive: true, intraState: true }).totalTax).toBe(0);
  });
});

describe("bill round-off", () => {
  it("rounds to the nearest rupee", () => {
    expect(roundBill(10049)).toEqual({ rounded: 10000, roundOff: -49 });
    expect(roundBill(10050)).toEqual({ rounded: 10100, roundOff: 50 });
  });
});

describe("coupon discount", () => {
  it("applies percentage with a cap", () => {
    expect(couponDiscount(100000, { discountType: "PERCENTAGE", discountValue: 20, maxDiscount: 15000, minOrderValue: 50000 })).toBe(15000);
  });
  it("returns 0 below minimum order value", () => {
    expect(couponDiscount(40000, { discountType: "FIXED", discountValue: 5000, minOrderValue: 50000 })).toBe(0);
  });
  it("never exceeds the eligible amount", () => {
    expect(couponDiscount(3000, { discountType: "FIXED", discountValue: 5000, minOrderValue: 0 })).toBe(3000);
  });
});
