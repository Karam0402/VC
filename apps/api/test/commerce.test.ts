import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { hmacHex } from "../src/commerce/payment-gateway";
import { OrdersService } from "../src/commerce/orders.service";
import { addDays, istDate } from "../src/commerce/time";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
let gst5: string;
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const KEY_SECRET = "test-razorpay-key-secret";
const WEBHOOK_SECRET = "test-razorpay-webhook-secret";

// Branch in Pune; "near" is ~1.5 km by road, "far" is Mumbai (out of range).
const BRANCH = { lat: 18.5204, lng: 73.8567 };
const NEAR = { latitude: 18.53, longitude: 73.86 };
const MID = { latitude: 18.556, longitude: 73.8567 }; // ~4 km straight, ~5.2 km by road
const FAR = { latitude: 19.076, longitude: 72.8777 };

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  gst5 = (await t.prisma.taxRate.findFirstOrThrow({ where: { name: "GST 5%" } })).id;

  await t.http
    .patch("/api/v1/admin/store")
    .set(bearer(owner))
    .send({ latitude: BRANCH.lat, longitude: BRANCH.lng, acceptsOnlineOrders: true, deliveryEnabled: true, pickupEnabled: true, deliveryRadiusKm: 10, minOrderValue: "100.00", freeDeliveryAbove: "1000.00", pickupLeadMinutes: 0 })
    .expect(200);
  // Open all day, every day, so results don't depend on when the tests run.
  await t.http
    .put("/api/v1/admin/store/hours")
    .set(bearer(owner))
    .send({ days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "00:00", closesAt: "23:59" })) })
    .expect(200);
  await t.http.post("/api/v1/admin/store/delivery-rules").set(bearer(owner)).send({ maxDistanceKm: 3, charge: "30.00" }).expect(201);
  await t.http.post("/api/v1/admin/store/delivery-rules").set(bearer(owner)).send({ maxDistanceKm: 8, charge: "60.00" }).expect(201);
  const branch = await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } });
  await t.prisma.branch.update({ where: { id: branch.id }, data: { state: "Maharashtra", stateCode: "27" } });
  const settings = await t.prisma.businessSettings.findFirstOrThrow();
  await t.prisma.businessSettings.update({
    where: { id: settings.id },
    data: { loyaltyPointsPerRupee: "0.1", loyaltyPointValue: "0.5", referralBonusPoints: 50, pricesIncludeTax: true, paymentConfig: JSON.stringify({ cod: true, online: true }) },
  });
});
afterAll(() => t.close());

async function product(price = "200.00", extra: Record<string, unknown> = {}) {
  const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `Cat ${uniq()}`, catalogType: "BAKERY" }).expect(201);
  const sku = `SKU-${uniq()}`.toUpperCase();
  const r = await t.http
    .post("/api/v1/admin/products")
    .set(bearer(owner))
    .send({ categoryId: cat.body.data.id, taxRateId: gst5, name: `Brownie ${uniq()}`, prepTimeMinutes: 0, variants: [{ name: "Box", sku, mrp: price, sellingPrice: price }], ...extra })
    .expect(201);
  return { id: r.body.data.id as string, variantId: r.body.data.variants[0].id as string, categoryId: cat.body.data.id as string };
}

async function address(token: string, where: { latitude: number; longitude: number } = NEAR, state = "Maharashtra") {
  const r = await t.http
    .post("/api/v1/me/addresses")
    .set(bearer(token))
    .send({ recipientName: "Asha Patil", phone: "9876543210", addressLine1: "12 FC Road", city: "Pune", state, pincode: "411004", ...where })
    .expect(201);
  return r.body.data.id as string;
}

async function coupon(extra: Record<string, unknown> = {}) {
  const code = `C${uniq()}`.toUpperCase().slice(0, 20);
  const now = Date.now();
  await t.http
    .post("/api/v1/admin/coupons")
    .set(bearer(owner))
    .send({ code, title: "Test offer", discountType: "FIXED", discountValue: "50.00", startsAt: new Date(now - 60_000).toISOString(), expiresAt: new Date(now + 86_400_000).toISOString(), ...extra })
    .expect(201);
  return code;
}

async function addToCart(token: string, variantId: string, quantity = 1) {
  return t.http.post("/api/v1/cart/items").set(bearer(token)).send({ variantId, quantity }).expect(201);
}

async function placeOrder(token: string, checkout: Record<string, unknown>, paymentMethod: "COD" | "ONLINE" = "COD", key = randomUUID()) {
  return t.http.post("/api/v1/orders").set(bearer(token)).set("Idempotency-Key", key).send({ checkout, paymentMethod });
}

async function setStatus(id: string, status: string, token = owner) {
  const d = await t.http.get(`/api/v1/admin/orders/${id}`).set(bearer(token)).expect(200);
  return t.http.patch(`/api/v1/admin/orders/${id}/status`).set(bearer(token)).send({ status, version: d.body.data.version });
}

const sign = (orderId: string, paymentId: string) => hmacHex(KEY_SECRET, `${orderId}|${paymentId}`);

function webhook(body: unknown, eventId = `evt_${uniq()}`, secret = WEBHOOK_SECRET) {
  const raw = JSON.stringify(body);
  return t.http.post("/api/v1/payments/razorpay/webhook").set("Content-Type", "application/json").set("x-razorpay-signature", hmacHex(secret, raw)).set("x-razorpay-event-id", eventId).send(raw);
}

// ===================================================================== cart

describe("cart", () => {
  it("gives guests a cart token, merges identical lines and moves the cart over on sign-in", async () => {
    const p = await product("150.00");
    const first = await t.http.post("/api/v1/cart/items").send({ variantId: p.variantId, quantity: 1 }).expect(201);
    const token = first.body.data.cartToken as string;
    expect(token).toMatch(/^[\w-]{20,}$/);
    const again = await t.http.post("/api/v1/cart/items").set("X-Cart-Token", token).send({ variantId: p.variantId, quantity: 2 }).expect(201);
    expect(again.body.data.items).toHaveLength(1);
    expect(again.body.data.items[0]).toMatchObject({ quantity: 3, unitPrice: "150.00", lineTotal: "450.00" });
    expect(again.body.data.totals).toMatchObject({ subtotal: "450.00", total: "450.00" });

    const c = await signUpCustomer(t);
    await addToCart(c.accessToken, p.variantId, 1);
    const merged = await t.http.get("/api/v1/cart").set(bearer(c.accessToken)).set("X-Cart-Token", token).expect(200);
    expect(merged.body.data.items).toHaveLength(1);
    expect(merged.body.data.items[0].quantity).toBe(4);
    expect(merged.body.data.cartToken).toBeNull();
    // The guest cart is gone.
    const guest = await t.http.get("/api/v1/cart").set("X-Cart-Token", token).expect(200);
    expect(guest.body.data.items).toEqual([]);
  });

  it("updates, removes and clears lines; rejects hidden products and quantity limits", async () => {
    const c = await signUpCustomer(t);
    const p = await product("120.00", { maxQtyPerOrder: 3 });
    const added = await addToCart(c.accessToken, p.variantId, 2);
    const lineId = added.body.data.items[0].id;
    const upd = await t.http.patch(`/api/v1/cart/items/${lineId}`).set(bearer(c.accessToken)).send({ quantity: 3 }).expect(200);
    expect(upd.body.data.itemCount).toBe(3);
    await t.http.patch(`/api/v1/cart/items/${randomUUID()}`).set(bearer(c.accessToken)).send({ quantity: 1 }).expect(404);
    await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send({ variantId: p.variantId, quantity: 5 }).expect(422);

    const hidden = await product("99.00", { availableOnline: false });
    const r = await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send({ variantId: hidden.variantId, quantity: 1 }).expect(422);
    expect(r.body.error.code).toBe("UNAVAILABLE");

    const removed = await t.http.delete(`/api/v1/cart/items/${lineId}`).set(bearer(c.accessToken)).expect(200);
    expect(removed.body.data.items).toEqual([]);
    await addToCart(c.accessToken, p.variantId, 1);
    const cleared = await t.http.delete("/api/v1/cart").set(bearer(c.accessToken)).expect(200);
    expect(cleared.body.data.itemCount).toBe(0);
  });

  it("prices custom cakes from the chosen flavour and weight, and never merges them", async () => {
    const c = await signUpCustomer(t);
    const flavour = await t.http.post("/api/v1/admin/cake-options").set(bearer(owner)).send({ type: "FLAVOUR", name: `Mango ${uniq()}`, pricePerKg: "800.00", priceAdjustment: "0" }).expect(201);
    const weight = await t.http.post("/api/v1/admin/cake-options").set(bearer(owner)).send({ type: "WEIGHT", name: `1.5 kg ${uniq()}`, weightKg: "1.5" }).expect(201);
    const design = await t.http.post("/api/v1/admin/cake-options").set(bearer(owner)).send({ type: "DESIGN", name: `Photo ${uniq()}`, priceAdjustment: "150.00" }).expect(201);
    const cake = await product("500.00", { isCustomCake: true });
    const body = { variantId: cake.variantId, quantity: 1, cake: { flavourId: flavour.body.data.id, weightId: weight.body.data.id, designId: design.body.data.id, messageOnCake: "Happy Birthday Riya" } };
    await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send(body).expect(201);
    const r = await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send(body).expect(201);
    expect(r.body.data.items).toHaveLength(2);
    // 800/kg × 1.5 kg = 1200, plus 150 for the design.
    expect(r.body.data.items[0]).toMatchObject({ unitPrice: "1200.00", unitTotal: "1350.00" });
    expect(r.body.data.items[0].cake).toMatchObject({ weightKg: "1.50", messageOnCake: "Happy Birthday Riya", customizationCharge: "150.00" });

    const plain = await product("80.00");
    const bad = await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send({ ...body, variantId: plain.variantId }).expect(422);
    expect(bad.body.error.code).toBe("NOT_CUSTOMISABLE");
  });

  it("applies valid coupons and explains invalid ones", async () => {
    const c = await signUpCustomer(t);
    const p = await product("300.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const bad = await t.http.put("/api/v1/cart/coupon").set(bearer(c.accessToken)).send({ code: "NOPE123" }).expect(422);
    expect(bad.body.error.code).toBe("COUPON_INVALID");

    const code = await coupon({ minOrderValue: "500.00" });
    const below = await t.http.put("/api/v1/cart/coupon").set(bearer(c.accessToken)).send({ code }).expect(200);
    expect(below.body.data.coupon).toMatchObject({ code, applied: false });
    expect(below.body.data.coupon.message).toBe("Add items worth Rs.200.00 more to use this coupon");

    await addToCart(c.accessToken, p.variantId, 1);
    const ok = await t.http.get("/api/v1/cart").set(bearer(c.accessToken)).expect(200);
    expect(ok.body.data.coupon).toMatchObject({ code, applied: true });
    expect(ok.body.data.totals).toMatchObject({ subtotal: "600.00", discount: "50.00", total: "550.00" });

    await t.http.delete("/api/v1/cart/coupon").set(bearer(c.accessToken)).expect(200);
  });
});

// ================================================================= checkout

describe("checkout quote", () => {
  it("quotes pickup with GST split, and delivery by distance slab with free delivery over the threshold", async () => {
    const c = await signUpCustomer(t);
    const p = await product("210.00");
    await addToCart(c.accessToken, p.variantId, 2);

    const pickup = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "PICKUP" }).expect(200);
    expect(pickup.body.data.canPlaceOrder).toBe(true);
    // ₹420 including 5% GST: taxable 400, CGST 10, SGST 10.
    expect(pickup.body.data.totals).toMatchObject({ subtotal: "420.00", taxable: "400.00", cgst: "10.00", sgst: "10.00", igst: "0.00", deliveryCharge: "0.00", total: "420.00" });
    expect(pickup.body.data.payment).toMatchObject({ online: true, cod: true, razorpayKeyId: "rzp_test_e2e000000000" });

    const near = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "DELIVERY", addressId: await address(c.accessToken, NEAR) }).expect(200);
    expect(near.body.data.totals).toMatchObject({ deliveryCharge: "30.00", total: "450.00" });

    const mid = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "DELIVERY", addressId: await address(c.accessToken, MID) }).expect(200);
    expect(mid.body.data.totals.deliveryCharge).toBe("60.00");

    const far = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "DELIVERY", addressId: await address(c.accessToken, FAR) }).expect(200);
    expect(far.body.data.canPlaceOrder).toBe(false);
    expect(far.body.data.blockers.join(" ")).toMatch(/km|deliver/i);

    await addToCart(c.accessToken, p.variantId, 3); // ₹1050 → free delivery
    const free = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "DELIVERY", addressId: (near.body.data.fulfillment.addressId as string) }).expect(200);
    expect(free.body.data.totals).toMatchObject({ subtotal: "1050.00", deliveryCharge: "0.00", total: "1050.00" });
  });

  it("charges IGST for another state and blocks orders under the minimum", async () => {
    const c = await signUpCustomer(t);
    const p = await product("210.00");
    await addToCart(c.accessToken, p.variantId, 2);
    const other = await address(c.accessToken, NEAR, "Karnataka");
    const q = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "DELIVERY", addressId: other }).expect(200);
    expect(q.body.data.totals).toMatchObject({ cgst: "0.00", sgst: "0.00", igst: "20.00" });

    const c2 = await signUpCustomer(t);
    const cheap = await product("40.00");
    await addToCart(c2.accessToken, cheap.variantId, 1);
    const small = await t.http.post("/api/v1/checkout/quote").set(bearer(c2.accessToken)).send({ fulfillmentType: "PICKUP" }).expect(200);
    expect(small.body.data.canPlaceOrder).toBe(false);
    expect(small.body.data.blockers).toContain("Minimum order is Rs.100.00");
    const placed = await placeOrder(c2.accessToken, { fulfillmentType: "PICKUP" });
    expect(placed.status).toBe(422);
    expect(placed.body.error.code).toBe("CHECKOUT_BLOCKED");
  });

  it("redeems reward points up to half the order", async () => {
    const c = await signUpCustomer(t);
    await t.prisma.user.update({ where: { id: c.user.id }, data: { loyaltyBalance: 1000 } });
    const p = await product("200.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const q = await t.http.post("/api/v1/checkout/quote").set(bearer(c.accessToken)).send({ fulfillmentType: "PICKUP", loyaltyPoints: 1000 }).expect(200);
    // 1 point = ₹0.50; at most 50% of ₹200 = ₹100 = 200 points.
    expect(q.body.data.loyalty).toMatchObject({ balance: 1000, pointsUsed: 200, enabled: true });
    expect(q.body.data.totals).toMatchObject({ loyaltyDiscount: "100.00", total: "100.00" });
  });
});

// =================================================================== orders

describe("cash on delivery orders", () => {
  it("places an order once per idempotency key, uses the coupon and points, and clears the cart", async () => {
    const c = await signUpCustomer(t);
    await t.prisma.user.update({ where: { id: c.user.id }, data: { loyaltyBalance: 40 } });
    const p = await product("250.00");
    await addToCart(c.accessToken, p.variantId, 2);
    const code = await coupon();
    const addressId = await address(c.accessToken);
    const checkout = { fulfillmentType: "DELIVERY", addressId, couponCode: code, loyaltyPoints: 40, notes: "Ring the bell" };
    const key = randomUUID();

    const first = await placeOrder(c.accessToken, checkout, "COD", key);
    expect(first.status).toBe(201);
    const order = first.body.data.order;
    expect(first.body.data.payment).toBeNull();
    expect(order).toMatchObject({ status: "PLACED", paymentStatus: "UNPAID", paymentProvider: "CASH_ON_DELIVERY", couponCode: code, notes: "Ring the bell", canCancel: true, canPay: false });
    // 500 − 50 coupon − 20 (40 points) + 30 delivery = 460
    expect(order.totals).toMatchObject({ subtotal: "500.00", couponDiscount: "50.00", loyaltyDiscount: "20.00", deliveryCharge: "30.00", total: "460.00" });
    expect(order.orderNumber).toMatch(/\d/);

    const replay = await placeOrder(c.accessToken, checkout, "COD", key);
    expect(replay.status).toBe(201);
    expect(replay.body.data.order.id).toBe(order.id);
    expect(await t.prisma.order.count({ where: { customerId: c.user.id } })).toBe(1);

    const cart = await t.http.get("/api/v1/cart").set(bearer(c.accessToken)).expect(200);
    expect(cart.body.data.items).toEqual([]);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } });
    expect(user.loyaltyBalance).toBe(0);
    expect(await t.prisma.couponUsage.count({ where: { orderId: order.id } })).toBe(1);

    // Same coupon again (limit 1 per customer) is refused.
    await addToCart(c.accessToken, p.variantId, 2);
    const again = await placeOrder(c.accessToken, { fulfillmentType: "PICKUP", couponCode: code });
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe("COUPON_INVALID");

    const list = await t.http.get("/api/v1/orders?status=active").set(bearer(c.accessToken)).expect(200);
    expect(list.body.data[0]).toMatchObject({ id: order.id, itemCount: 2, total: "460.00" });

    const notes = await t.http.get("/api/v1/me/notifications").set(bearer(c.accessToken)).expect(200);
    await expect.poll(async () => (await t.http.get("/api/v1/me/notifications").set(bearer(c.accessToken))).body.meta.total).toBeGreaterThanOrEqual(notes.body.meta.total);
  });

  it("requires an idempotency key and a non-empty cart", async () => {
    const c = await signUpCustomer(t);
    const noKey = await t.http.post("/api/v1/orders").set(bearer(c.accessToken)).send({ checkout: { fulfillmentType: "PICKUP" }, paymentMethod: "COD" });
    expect(noKey.status).toBe(400);
    const empty = await placeOrder(c.accessToken, { fulfillmentType: "PICKUP" });
    expect(empty.status).toBe(422);
    expect(empty.body.error.message).toMatch(/empty/i);
  });

  it("lets only one order use the last coupon redemption when two arrive together", async () => {
    const code = await coupon({ usageLimitTotal: 1 });
    const p = await product("300.00");
    const a = await signUpCustomer(t);
    const b = await signUpCustomer(t);
    await addToCart(a.accessToken, p.variantId, 1);
    await addToCart(b.accessToken, p.variantId, 1);
    const results = await Promise.all([placeOrder(a.accessToken, { fulfillmentType: "PICKUP", couponCode: code }), placeOrder(b.accessToken, { fulfillmentType: "PICKUP", couponCode: code })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    const row = await t.prisma.coupon.findFirstOrThrow({ where: { code } });
    expect(row.usedCount).toBe(1);
  });

  it("creates a single order for two simultaneous requests with the same key", async () => {
    const c = await signUpCustomer(t);
    const p = await product("300.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const key = randomUUID();
    const [r1, r2] = await Promise.all([placeOrder(c.accessToken, { fulfillmentType: "PICKUP" }, "COD", key), placeOrder(c.accessToken, { fulfillmentType: "PICKUP" }, "COD", key)]);
    expect([r1.status, r2.status].filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
    expect(await t.prisma.order.count({ where: { customerId: c.user.id } })).toBe(1);
  });
});

describe("online payment", () => {
  async function onlineOrder() {
    const c = await signUpCustomer(t);
    const p = await product("400.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const r = await placeOrder(c.accessToken, { fulfillmentType: "PICKUP" }, "ONLINE");
    expect(r.status).toBe(201);
    return { c, order: r.body.data.order, payment: r.body.data.payment };
  }

  it("hands off to Razorpay, rejects a bad signature and places the order on a good one (idempotently)", async () => {
    const { c, order, payment } = await onlineOrder();
    expect(order).toMatchObject({ status: "PENDING_PAYMENT", paymentStatus: "PENDING", canPay: true });
    expect(payment).toMatchObject({ provider: "RAZORPAY", keyId: "rzp_test_e2e000000000", amount: 40000, currency: "INR" });
    expect(t.razorpay.orders.at(-1)).toMatchObject({ id: payment.razorpayOrderId, amount: 40000 });

    const pay = await t.http.post(`/api/v1/orders/${order.id}/pay`).set(bearer(c.accessToken)).expect(200);
    expect(pay.body.data.razorpayOrderId).toBe(payment.razorpayOrderId); // reuses the open Razorpay order

    const bad = await t.http.post(`/api/v1/orders/${order.id}/payments/verify`).set(bearer(c.accessToken)).send({ razorpayOrderId: payment.razorpayOrderId, razorpayPaymentId: "pay_fake000001", razorpaySignature: "a".repeat(64) });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("PAYMENT_VERIFICATION_FAILED");

    const body = { razorpayOrderId: payment.razorpayOrderId, razorpayPaymentId: "pay_good000001", razorpaySignature: sign(payment.razorpayOrderId, "pay_good000001") };
    const ok = await t.http.post(`/api/v1/orders/${order.id}/payments/verify`).set(bearer(c.accessToken)).send(body).expect(200);
    expect(ok.body.data).toMatchObject({ status: "PLACED", paymentStatus: "PAID", totals: { paid: "400.00" }, canPay: false });
    const twice = await t.http.post(`/api/v1/orders/${order.id}/payments/verify`).set(bearer(c.accessToken)).send(body).expect(200);
    expect(twice.body.data.totals.paid).toBe("400.00");

    await t.http.post(`/api/v1/orders/${order.id}/pay`).set(bearer(c.accessToken)).expect(422);
    // Other customers can't see it.
    const other = await signUpCustomer(t);
    await t.http.get(`/api/v1/orders/${order.id}`).set(bearer(other.accessToken)).expect(404);
  });

  it("accepts signed webhooks once and rejects unsigned ones", async () => {
    const { c, order, payment } = await onlineOrder();
    const event = { event: "payment.captured", payload: { payment: { entity: { id: "pay_hook000001", order_id: payment.razorpayOrderId, amount: 40000, method: "upi" } } }, created_at: 1 };
    const forged = await webhook(event, `evt_${uniq()}`, "wrong-secret");
    expect(forged.status).toBe(400);

    const id = `evt_${uniq()}`;
    const first = await webhook(event, id).expect(200);
    expect(first.body.data).toEqual({ received: true, duplicate: false });
    const dup = await webhook(event, id).expect(200);
    expect(dup.body.data.duplicate).toBe(true);

    const d = await t.http.get(`/api/v1/orders/${order.id}`).set(bearer(c.accessToken)).expect(200);
    expect(d.body.data).toMatchObject({ status: "PLACED", paymentStatus: "PAID" });
    const admin = await t.http.get(`/api/v1/admin/orders/${order.id}`).set(bearer(owner)).expect(200);
    expect(admin.body.data.payments[0]).toMatchObject({ status: "CAPTURED", method: "UPI", razorpayPaymentId: "pay_hook000001" });
  });

  it("refunds in full when a paid order is cancelled, and returns coupon and points", async () => {
    const c = await signUpCustomer(t);
    await t.prisma.user.update({ where: { id: c.user.id }, data: { loyaltyBalance: 100 } });
    const p = await product("400.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const code = await coupon();
    const r = await placeOrder(c.accessToken, { fulfillmentType: "PICKUP", couponCode: code, loyaltyPoints: 100 }, "ONLINE");
    expect(r.status).toBe(201);
    const { order, payment } = r.body.data;
    expect(order.totals.total).toBe("300.00"); // 400 − 50 − 50
    await t.http.post(`/api/v1/orders/${order.id}/payments/verify`).set(bearer(c.accessToken)).send({ razorpayOrderId: payment.razorpayOrderId, razorpayPaymentId: "pay_cancel00001", razorpaySignature: sign(payment.razorpayOrderId, "pay_cancel00001") }).expect(200);

    const cancelled = await t.http.post(`/api/v1/orders/${order.id}/cancel`).set(bearer(c.accessToken)).send({ reason: "Ordered by mistake" }).expect(200);
    expect(cancelled.body.data).toMatchObject({ status: "CANCELLED", paymentStatus: "REFUNDED", totals: { refunded: "300.00" }, canCancel: false });
    expect(cancelled.body.data.refunds[0]).toMatchObject({ amount: "300.00", status: "COMPLETED" });
    expect(t.razorpay.refunds.at(-1)).toEqual({ paymentId: "pay_cancel00001", amount: 30000 });
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } })).loyaltyBalance).toBe(100);
    expect((await t.prisma.coupon.findFirstOrThrow({ where: { code } })).usedCount).toBe(0);

    await t.http.post(`/api/v1/orders/${order.id}/cancel`).set(bearer(c.accessToken)).send({ reason: "Again" }).expect(409);
  });

  it("refunds a payment that arrives after the order expired", async () => {
    const { c, order, payment } = await onlineOrder();
    await t.prisma.order.update({ where: { id: order.id }, data: { createdAt: new Date(Date.now() - 60 * 60_000) } });
    const expired = await t.app.get(OrdersService).runExpiryJob();
    expect(expired).toBeGreaterThanOrEqual(1);
    const d = await t.http.get(`/api/v1/orders/${order.id}`).set(bearer(c.accessToken)).expect(200);
    expect(d.body.data).toMatchObject({ status: "CANCELLED", paymentStatus: "FAILED" });

    await webhook({ event: "payment.captured", payload: { payment: { entity: { id: "pay_late000001", order_id: payment.razorpayOrderId, amount: 40000, method: "card" } } } }).expect(200);
    const after = await t.http.get(`/api/v1/orders/${order.id}`).set(bearer(c.accessToken)).expect(200);
    expect(after.body.data).toMatchObject({ status: "CANCELLED", paymentStatus: "REFUNDED", totals: { paid: "400.00", refunded: "400.00" } });
  });

  it("releases the coupon if Razorpay can't be reached", async () => {
    const c = await signUpCustomer(t);
    const p = await product("400.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const code = await coupon();
    t.razorpay.failNextCreate = true;
    const r = await placeOrder(c.accessToken, { fulfillmentType: "PICKUP", couponCode: code }, "ONLINE");
    expect(r.status).toBe(500);
    expect((await t.prisma.coupon.findFirstOrThrow({ where: { code } })).usedCount).toBe(0);
    const o = await t.prisma.order.findFirstOrThrow({ where: { customerId: c.user.id } });
    expect(o.status).toBe("CANCELLED");
  });
});

// ==================================================================== staff

describe("staff order handling", () => {
  it("moves a COD delivery order through to delivered: cash collected, invoice issued, points and referral bonus awarded", async () => {
    const referrer = await signUpCustomer(t);
    const c = await signUpCustomer(t);
    await t.prisma.user.update({ where: { id: c.user.id }, data: { referredById: referrer.user.id } });
    const p = await product("500.00");
    await addToCart(c.accessToken, p.variantId, 2);
    const placed = await placeOrder(c.accessToken, { fulfillmentType: "DELIVERY", addressId: await address(c.accessToken) });
    expect(placed.status).toBe(201);
    const id = placed.body.data.order.id as string;
    expect(placed.body.data.order.totals.total).toBe("1000.00"); // free delivery at ₹1000

    await t.http.get(`/api/v1/orders/${id}/invoice.pdf`).set(bearer(c.accessToken)).expect(404);

    // Stale version is refused.
    const stale = await t.http.patch(`/api/v1/admin/orders/${id}/status`).set(bearer(owner)).send({ status: "CONFIRMED", version: 99 });
    expect(stale.status).toBe(409);
    // Skipping steps is refused.
    const skip = await setStatus(id, "DELIVERED");
    expect(skip.status).toBe(409);
    expect(skip.body.error.code).toBe("INVALID_TRANSITION");

    for (const s of ["CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP"]) expect((await setStatus(id, s)).status).toBe(200);
    const out = await t.http
      .patch(`/api/v1/admin/orders/${id}/status`)
      .set(bearer(owner))
      .send({ status: "OUT_FOR_DELIVERY", version: (await t.http.get(`/api/v1/admin/orders/${id}`).set(bearer(owner))).body.data.version, deliveryPartnerName: "Ravi", deliveryPartnerPhone: "9876500000" })
      .expect(200);
    expect(out.body.data.deliveryPartner).toEqual({ name: "Ravi", phone: "9876500000" });
    const cantCancel = await t.http.post(`/api/v1/orders/${id}/cancel`).set(bearer(c.accessToken)).send({ reason: "Changed my mind" });
    expect(cantCancel.status).toBe(409);

    const done = await setStatus(id, "DELIVERED");
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID", totals: { paid: "1000.00" }, loyalty: { earned: 100 } });
    expect(done.body.data.payments.find((x: { provider: string }) => x.provider === "CASH_ON_DELIVERY")).toMatchObject({ method: "CASH", status: "CAPTURED", amount: "1000.00" });
    expect(done.body.data.invoice.number).toBeTruthy();
    expect(done.body.data.tracking.steps.every((s: { done: boolean }) => s.done)).toBe(true);

    const pdf = await t.http.get(`/api/v1/orders/${id}/invoice.pdf`).set(bearer(c.accessToken)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (d: Buffer) => chunks.push(d));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe("%PDF");

    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } })).loyaltyBalance).toBe(100);
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: referrer.user.id } })).loyaltyBalance).toBe(50);
    const loyalty = await t.http.get("/api/v1/me/loyalty").set(bearer(c.accessToken)).expect(200);
    expect(loyalty.body.data.balance).toBe(100);
  });

  it("checks permissions: cashiers update status but can't cancel or refund; customers can't use admin routes", async () => {
    const c = await signUpCustomer(t);
    const p = await product("300.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const id = (await placeOrder(c.accessToken, { fulfillmentType: "PICKUP" })).body.data.order.id as string;
    const cashier = await createStaff(t, [{ code: "CASHIER" }]);
    expect((await setStatus(id, "CONFIRMED", cashier.accessToken)).status).toBe(200);
    expect((await setStatus(id, "CANCELLED", cashier.accessToken)).status).toBe(403);
    await t.http.post(`/api/v1/admin/orders/${id}/refunds`).set(bearer(cashier.accessToken)).send({ amount: "10.00", reason: "Test refund" }).expect(403);
    await t.http.get("/api/v1/admin/orders").set(bearer(c.accessToken)).expect(403);
    await t.http.post("/api/v1/checkout/quote").set(bearer(owner)).send({ fulfillmentType: "PICKUP" }).expect(403);

    const byOwner = await setStatus(id, "CANCELLED");
    expect(byOwner.status).toBe(200);
    expect(byOwner.body.data.tracking.cancelled).toMatchObject({ by: "STAFF" });

    const list = await t.http.get(`/api/v1/admin/orders?status=CANCELLED&q=${encodeURIComponent(c.phone.slice(-6))}`).set(bearer(owner)).expect(200);
    expect(list.body.data.map((o: { id: string }) => o.id)).toContain(id);
    // Search and date filter apply together: a date with no orders finds nothing.
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const q = encodeURIComponent(c.phone.slice(-6));
    const sameDay = await t.http.get(`/api/v1/admin/orders?date=${today}&q=${q}`).set(bearer(owner)).expect(200);
    expect(sameDay.body.data.map((o: { id: string }) => o.id)).toContain(id);
    const otherDay = await t.http.get(`/api/v1/admin/orders?date=2020-01-01&q=${q}`).set(bearer(owner)).expect(200);
    expect(otherDay.body.data).toHaveLength(0);
    // A search of "%" is literal text, not a wildcard.
    const pct = await t.http.get(`/api/v1/admin/orders?q=${encodeURIComponent("%")}`).set(bearer(owner)).expect(200);
    expect(pct.body.data.map((o: { id: string }) => o.id)).not.toContain(id);
  });

  it("refunds part of an online payment", async () => {
    const c = await signUpCustomer(t);
    const p = await product("400.00");
    await addToCart(c.accessToken, p.variantId, 1);
    const { order, payment } = (await placeOrder(c.accessToken, { fulfillmentType: "PICKUP" }, "ONLINE")).body.data;
    await t.http.post(`/api/v1/orders/${order.id}/payments/verify`).set(bearer(c.accessToken)).send({ razorpayOrderId: payment.razorpayOrderId, razorpayPaymentId: "pay_part000001", razorpaySignature: sign(payment.razorpayOrderId, "pay_part000001") }).expect(200);
    const r = await t.http.post(`/api/v1/admin/orders/${order.id}/refunds`).set(bearer(owner)).send({ amount: "100.00", reason: "One item was missing" }).expect(201);
    expect(r.body.data).toMatchObject({ amount: "100.00", status: "COMPLETED" });
    await t.http.post(`/api/v1/admin/orders/${order.id}/refunds`).set(bearer(owner)).send({ amount: "301.00", reason: "Too much" }).expect(400);
    const d = await t.http.get(`/api/v1/orders/${order.id}`).set(bearer(c.accessToken)).expect(200);
    expect(d.body.data).toMatchObject({ paymentStatus: "PARTIALLY_REFUNDED", totals: { refunded: "100.00" } });
  });
});

describe("slots, reorder and store info", () => {
  it("fills a slot at its capacity", async () => {
    const label = `Late ${uniq()}`.slice(0, 30);
    const store = await t.http.post("/api/v1/admin/store/slots").set(bearer(owner)).send({ label, startsAt: "21:00", endsAt: "22:00", maxOrders: 1, extraCharge: "25.00" }).expect(201);
    const slot = store.body.data.slots.find((s: { label: string }) => s.label === label);
    const date = addDays(istDate(), 2);
    const p = await product("300.00");

    const a = await signUpCustomer(t);
    await addToCart(a.accessToken, p.variantId, 1);
    const q = await t.http.post("/api/v1/checkout/quote").set(bearer(a.accessToken)).send({ fulfillmentType: "PICKUP", scheduledDate: date, slotId: slot.id }).expect(200);
    expect(q.body.data.totals).toMatchObject({ slotCharge: "25.00", total: "325.00" });
    expect((await placeOrder(a.accessToken, { fulfillmentType: "PICKUP", scheduledDate: date, slotId: slot.id })).status).toBe(201);

    const slots = await t.http.get(`/api/v1/store/slots?date=${date}`).expect(200);
    expect(slots.body.data[0].slots.find((s: { id: string }) => s.id === slot.id)).toMatchObject({ available: false, reason: "FULL" });

    const b = await signUpCustomer(t);
    await addToCart(b.accessToken, p.variantId, 1);
    const full = await placeOrder(b.accessToken, { fulfillmentType: "PICKUP", scheduledDate: date, slotId: slot.id });
    expect(full.status).toBe(422);
    expect(full.body.error.message).toMatch(/full/);
    await t.http.patch(`/api/v1/admin/store/slots/${slot.id}`).set(bearer(owner)).send({ isActive: false }).expect(200);
  });

  it("puts a past order's items back in the cart", async () => {
    const c = await signUpCustomer(t);
    const p1 = await product("150.00");
    const p2 = await product("150.00");
    await addToCart(c.accessToken, p1.variantId, 2);
    await addToCart(c.accessToken, p2.variantId, 1);
    const id = (await placeOrder(c.accessToken, { fulfillmentType: "PICKUP" })).body.data.order.id as string;
    await t.http.patch(`/api/v1/admin/products/${p2.id}`).set(bearer(owner)).send({ availableOnline: false }).expect(200);
    const r = await t.http.post(`/api/v1/orders/${id}/reorder`).set(bearer(c.accessToken)).expect(200);
    expect(r.body.data.cart.items).toHaveLength(1);
    expect(r.body.data.cart.items[0]).toMatchObject({ variantId: p1.variantId, quantity: 2 });
    expect(r.body.data.skipped).toHaveLength(1);
  });

  it("publishes store info for the storefront", async () => {
    const r = await t.http.get("/api/v1/store").expect(200);
    expect(r.body.data).toMatchObject({ openNow: true, acceptsOnlineOrders: true, minOrderValue: "100.00", delivery: { enabled: true, radiusKm: "10", freeDeliveryAbove: "1000.00" }, loyalty: { pointValue: "0.50" } });
    expect(r.body.data.hours).toHaveLength(7);
  });
});
