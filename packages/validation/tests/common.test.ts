import { describe, expect, it } from "vitest";
import { gstin, indianMobile, moneyString, password, pincode } from "../src/common";
import { registerSchema } from "../src/auth";

describe("indianMobile", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["919876543210", "+919876543210"],
  ])("normalises %s", (input, expected) => {
    expect(indianMobile.parse(input)).toBe(expected);
  });

  it.each(["12345", "5876543210", "98765432101"])("rejects %s", (input) => {
    expect(indianMobile.safeParse(input).success).toBe(false);
  });
});

describe("field formats", () => {
  it("validates PIN codes", () => {
    expect(pincode.safeParse("110001").success).toBe(true);
    expect(pincode.safeParse("011001").success).toBe(false);
  });
  it("validates and uppercases GSTIN", () => {
    expect(gstin.parse("27aapfu0939f1zv")).toBe("27AAPFU0939F1ZV");
    expect(gstin.safeParse("27AAPFU0939F1Z").success).toBe(false);
  });
  it("rejects float-like money with 3 decimals", () => {
    expect(moneyString.safeParse("10.50").success).toBe(true);
    expect(moneyString.safeParse("10.505").success).toBe(false);
    expect(moneyString.safeParse("-1").success).toBe(false);
  });
  it("enforces password strength", () => {
    expect(password.safeParse("weakpass").success).toBe(false);
    expect(password.safeParse("Strong123").success).toBe(true);
  });
});

describe("registerSchema", () => {
  it("normalises email and phone", () => {
    const r = registerSchema.parse({
      fullName: "Asha",
      email: "  Asha@Example.COM ",
      phone: "98765 43210",
      password: "Strong123",
    });
    expect(r.email).toBe("asha@example.com");
    expect(r.phone).toBe("+919876543210");
  });
});

describe("edit (PATCH) schemas", () => {
  it("never fill in defaults for fields the edit didn't send", async () => {
    const v = await import("../src");
    expect(v.updateCouponSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(v.updateInventoryItemSchema.parse({ name: "Amul butter" })).toEqual({ name: "Amul butter" });
    expect(v.updateSupplierSchema.parse({ name: "Pune Dairy" })).toEqual({ name: "Pune Dairy" });
    expect(v.updateTerminalSchema.parse({ name: "Front" })).toEqual({ name: "Front" });
    for (const [name, schema] of Object.entries(v)) {
      if (!name.startsWith("update") || !(schema instanceof Object) || !("safeParse" in schema)) continue;
      const r = (schema as { safeParse: (x: unknown) => { success: boolean; data?: unknown } }).safeParse({});
      if (r.success) expect(r.data, name).toEqual({});
    }
  });
});
