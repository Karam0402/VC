import { describe, expect, it } from "vitest";
import { razorpayCheckoutHtml } from "../src/lib/razorpay-html";

describe("razorpay checkout page", () => {
  const handoff = { provider: "RAZORPAY" as const, keyId: "rzp_test_abc", razorpayOrderId: "order_123", amount: 45000, currency: "INR", orderNumber: "ORD/MAIN/2026-27/000001" };

  it("embeds only public values and posts results back to the app", () => {
    const html = razorpayCheckoutHtml(handoff, { name: "Riya", email: null, contact: "+919876543210" }, "Test Bakery");
    expect(html).toContain('"key":"rzp_test_abc"');
    expect(html).toContain('"order_id":"order_123"');
    expect(html).toContain('"amount":45000');
    expect(html).toContain("ReactNativeWebView.postMessage");
    expect(html).toContain("https://checkout.razorpay.com/v1/checkout.js");
  });

  it("can't be broken out of by a hostile name", () => {
    const html = razorpayCheckoutHtml(handoff, { name: "</script><script>alert(1)</script>" }, "Test Bakery");
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html).toContain("\\u003c/script>");
  });
});
