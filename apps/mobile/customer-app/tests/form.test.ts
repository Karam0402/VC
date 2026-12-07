import { ApiError } from "@erp/api-client";
import { addressSchema } from "@erp/validation";
import { describe, expect, it } from "vitest";
import { apiErrors, validate } from "../src/lib/form";

describe("mobile form helpers", () => {
  it("returns field errors from the shared schema", () => {
    const r = validate(addressSchema, { recipientName: "A", phone: "123", addressLine1: "12 MG Road", city: "Pune", state: "Maharashtra", pincode: "12" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["phone", "pincode", "recipientName"]);
  });

  it("maps API errors and network failures to messages", () => {
    expect(apiErrors(new ApiError(400, "VALIDATION_FAILED", "Invalid", [{ path: "code", message: "Wrong OTP" }]))).toEqual({ code: "Wrong OTP" });
    expect(apiErrors(new ApiError(429, "RATE_LIMITED", "Too many attempts"))).toEqual({ _: "Too many attempts" });
    expect(apiErrors(new TypeError("Network request failed"))._).toMatch(/internet/);
  });
});
