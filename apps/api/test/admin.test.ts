import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { addDays, istDate } from "../src/commerce/time";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  await t.http.put("/api/v1/admin/store/hours").set(bearer(owner)).send({ days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "00:00", closesAt: "23:59" })) }).expect(200);
  await t.http.patch("/api/v1/admin/store").set(bearer(owner)).send({ minOrderValue: "0.00", pickupLeadMinutes: 0, pickupEnabled: true, acceptsOnlineOrders: true }).expect(200);
});
afterAll(() => t.close());

async function codOrder(token: string, price = "250.00", qty = 2) {
  const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `Cat ${uniq()}`, catalogType: "BAKERY" }).expect(201);
  const p = await t.http
    .post("/api/v1/admin/products")
    .set(bearer(owner))
    .send({ categoryId: cat.body.data.id, name: `Dash Cake ${uniq()}`, prepTimeMinutes: 0, variants: [{ name: "Box", sku: `D-${uniq()}`.toUpperCase(), mrp: price, sellingPrice: price }] })
    .expect(201);
  await t.http.post("/api/v1/cart/items").set(bearer(token)).send({ variantId: p.body.data.variants[0].id, quantity: qty }).expect(201);
  const r = await t.http.post("/api/v1/orders").set(bearer(token)).set("Idempotency-Key", randomUUID()).send({ checkout: { fulfillmentType: "PICKUP" }, paymentMethod: "COD" }).expect(201);
  return { orderId: r.body.data.order.id as string, productName: p.body.data.name as string };
}

describe("dashboard", () => {
  it("summarises today's online sales, the live queue and top products", async () => {
    const before = await t.http.get("/api/v1/admin/dashboard").set(bearer(owner)).expect(200);
    const c = await signUpCustomer(t);
    const a = await codOrder(c.accessToken, "250.00", 2);
    await codOrder(c.accessToken, "100.00", 1);
    const cancelled = await codOrder(c.accessToken, "999.00", 1);
    await t.http.post(`/api/v1/orders/${cancelled.orderId}/cancel`).set(bearer(c.accessToken)).send({ reason: "Changed my mind" }).expect(200);

    const r = await t.http.get("/api/v1/admin/dashboard").set(bearer(owner)).expect(200);
    const d = r.body.data;
    expect(d.range).toMatchObject({ to: istDate(), from: addDays(istDate(), -6), days: 7 });
    expect(d.series).toHaveLength(7);
    expect(d.totals.orders - before.body.data.totals.orders).toBe(2);
    expect(Number(d.totals.gross) - Number(before.body.data.totals.gross)).toBe(600);
    expect(d.totals.cancelled - before.body.data.totals.cancelled).toBe(1);
    expect(d.totals.newCustomers).toBeGreaterThanOrEqual(1);
    expect(d.series.at(-1).orders).toBeGreaterThanOrEqual(2);
    expect(d.topProducts.find((p: { name: string }) => p.name === a.productName)).toMatchObject({ quantity: 2, revenue: "500.00" });
    expect(d.byPaymentMethod.find((x: { key: string }) => x.key === "CASH_ON_DELIVERY").orders).toBeGreaterThanOrEqual(2);
    expect(d.liveOrders.PLACED).toBeGreaterThanOrEqual(2);
    // The queue shows the 8 oldest active orders, and other test files may already have filled it.
    expect(d.queue.length).toBeLessThanOrEqual(8);
    if (before.body.data.queue.length < 8) {
      expect(d.queue.some((o: { id: string }) => o.id === a.orderId)).toBe(true);
    }
  });

  it("validates the date range and needs dashboard access", async () => {
    await t.http.get("/api/v1/admin/dashboard?from=2026-12-10&to=2026-12-01").set(bearer(owner)).expect(400);
    const r = await t.http.get("/api/v1/admin/dashboard?from=2026-11-01&to=2026-11-30").set(bearer(owner)).expect(200);
    expect(r.body.data.series).toHaveLength(30);
    const kitchen = await createStaff(t, [{ code: "KITCHEN_STAFF" }]);
    await t.http.get("/api/v1/admin/dashboard").set(bearer(kitchen.accessToken)).expect(403);
    const c = await signUpCustomer(t);
    await t.http.get("/api/v1/admin/dashboard").set(bearer(c.accessToken)).expect(403);
  });
});

describe("customers", () => {
  it("lists and searches customers with order totals", async () => {
    const c = await signUpCustomer(t);
    await t.http.patch("/api/v1/me").set(bearer(c.accessToken)).send({ fullName: `Meera ${uniq()}` }).expect(200);
    await codOrder(c.accessToken, "300.00", 1);
    const list = await t.http.get(`/api/v1/admin/customers?q=${encodeURIComponent(c.phone.slice(-7))}`).set(bearer(owner)).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ id: c.user.id, orders: 1, spent: "300.00", status: "ACTIVE" });
    const top = await t.http.get("/api/v1/admin/customers?sort=spent&pageSize=5").set(bearer(owner)).expect(200);
    expect(top.body.meta.total).toBeGreaterThanOrEqual(1);
    const detail = await t.http.get(`/api/v1/admin/customers/${c.user.id}`).set(bearer(owner)).expect(200);
    expect(detail.body.data.stats).toMatchObject({ orders: 1, spent: "300.00" });
    expect(detail.body.data.orders).toHaveLength(1);
    await t.http.get(`/api/v1/admin/customers/${randomUUID()}`).set(bearer(owner)).expect(404);
  });

  it("adjusts reward points without going negative", async () => {
    const c = await signUpCustomer(t);
    const add = await t.http.post(`/api/v1/admin/customers/${c.user.id}/loyalty`).set(bearer(owner)).send({ points: 150, note: "Sorry for the late delivery" }).expect(200);
    expect(add.body.data.loyaltyBalance).toBe(150);
    const too = await t.http.post(`/api/v1/admin/customers/${c.user.id}/loyalty`).set(bearer(owner)).send({ points: -200, note: "Correction" });
    expect(too.status).toBe(422);
    await t.http.post(`/api/v1/admin/customers/${c.user.id}/loyalty`).set(bearer(owner)).send({ points: 0, note: "Nothing" }).expect(400);
    const mine = await t.http.get("/api/v1/me/loyalty").set(bearer(c.accessToken)).expect(200);
    expect(mine.body.data.balance).toBe(150);
    expect(mine.body.data.transactions[0]).toMatchObject({ points: 150, note: "Sorry for the late delivery" });

    const cashier = await createStaff(t, [{ code: "CASHIER" }]);
    await t.http.post(`/api/v1/admin/customers/${c.user.id}/loyalty`).set(bearer(cashier.accessToken)).send({ points: 10, note: "Nope nope" }).expect(403);
  });

  it("blocks a customer (ending their sessions) and unblocks them", async () => {
    const c = await signUpCustomer(t);
    await t.http.get("/api/v1/me").set(bearer(c.accessToken)).expect(200);
    const blocked = await t.http.patch(`/api/v1/admin/customers/${c.user.id}/status`).set(bearer(owner)).send({ status: "BLOCKED", reason: "Repeated fake orders" }).expect(200);
    expect(blocked.body.data.status).toBe("BLOCKED");
    const after = await t.http.get("/api/v1/me").set(bearer(c.accessToken));
    expect([401, 403]).toContain(after.status); // session ended
    const login = await t.http.post("/api/v1/auth/otp/request").send({ phone: c.phone });
    expect(login.status).toBe(202); // OTP is still sent (no account probing), but verify is refused
    const { lastOtp } = await import("./app");
    const verify = await t.http.post("/api/v1/auth/otp/verify").set("X-Client-Platform", "ANDROID").send({ phone: c.phone, code: lastOtp(t.sms, c.phone) });
    expect(verify.status).toBe(403);
    await t.http.post("/api/v1/auth/refresh").set("X-Client-Platform", "ANDROID").send({ refreshToken: c.refreshToken }).expect((r) => expect([401, 403]).toContain(r.status));
    await t.http.patch(`/api/v1/admin/customers/${c.user.id}/status`).set(bearer(owner)).send({ status: "ACTIVE", reason: "Cleared after call" }).expect(200);
  });
});

describe("business settings and branches", () => {
  it("updates legal details, tax mode, loyalty and payment methods", async () => {
    const r = await t.http.get("/api/v1/admin/settings").set(bearer(owner)).expect(200);
    expect(r.body.data).toHaveProperty("businessName");
    const bad = await t.http.patch("/api/v1/admin/settings").set(bearer(owner)).send({ gstin: "12345", fssaiLicenseNo: "12", paymentConfig: { cod: false, online: false } }).expect(400);
    expect(bad.body.error.details.map((d: { path: string }) => d.path).sort()).toEqual(["fssaiLicenseNo", "gstin", "paymentConfig"]);

    const u = await t.http
      .patch("/api/v1/admin/settings")
      .set(bearer(owner))
      .send({ legalName: "Sweet Crumbs Foods Pvt Ltd", gstin: "27aapcs1234k1z5", fssaiLicenseNo: "11521999000123", loyaltyPointsPerRupee: "0.05", loyaltyPointValue: "0.25", referralBonusPoints: 100, paymentConfig: { cod: false, online: true }, invoiceConfig: { footerNote: "Thank you!" } })
      .expect(200);
    expect(u.body.data).toMatchObject({ legalName: "Sweet Crumbs Foods Pvt Ltd", gstin: "27AAPCS1234K1Z5", loyaltyPointValue: "0.25", referralBonusPoints: 100, paymentConfig: { cod: false, online: true }, invoiceConfig: { footerNote: "Thank you!" } });
    const store = await t.http.get("/api/v1/store").expect(200);
    expect(store.body.data.loyalty.pointValue).toBe("0.25");
    // Restore COD for other tests.
    await t.http.patch("/api/v1/admin/settings").set(bearer(owner)).send({ paymentConfig: { cod: true, online: true }, legalName: "" }).expect(200);
    const cleared = await t.http.get("/api/v1/admin/settings").set(bearer(owner)).expect(200);
    expect(cleared.body.data.legalName).toBeNull();

    const cashier = await createStaff(t, [{ code: "CASHIER" }]);
    await t.http.patch("/api/v1/admin/settings").set(bearer(cashier.accessToken)).send({ businessName: "Hacked" }).expect(403);
  });

  it("sets the branch state (and its GST code) and checks the GSTIN matches", async () => {
    const list = await t.http.get("/api/v1/admin/branches").set(bearer(owner)).expect(200);
    const main = list.body.data.find((b: { code: string }) => b.code === "MAIN");
    expect(list.body.meta.states).toContain("Maharashtra");
    await t.http.patch(`/api/v1/admin/branches/${main.id}`).set(bearer(owner)).send({ state: "Atlantis" }).expect(400);
    const wrong = await t.http.patch(`/api/v1/admin/branches/${main.id}`).set(bearer(owner)).send({ state: "Karnataka", gstin: "27AAPCS1234K1Z5" }).expect(400);
    expect(wrong.body.error.details[0].path).toBe("gstin");
    const ok = await t.http.patch(`/api/v1/admin/branches/${main.id}`).set(bearer(owner)).send({ state: "maharashtra", gstin: "27AAPCS1234K1Z5", city: "Pune", pincode: "411004" }).expect(200);
    expect(ok.body.data).toMatchObject({ state: "Maharashtra", stateCode: "27", gstin: "27AAPCS1234K1Z5" });
  });

  it("manages holidays, which close the store for that day", async () => {
    const list = await t.http.get("/api/v1/admin/branches").set(bearer(owner)).expect(200);
    const main = list.body.data.find((b: { code: string }) => b.code === "MAIN");
    const date = addDays(istDate(), 3);
    const r = await t.http.post(`/api/v1/admin/branches/${main.id}/holidays`).set(bearer(owner)).send({ date, reason: "Diwali" }).expect(201);
    const h = r.body.data.find((x: { date: string }) => x.date === date);
    expect(h).toMatchObject({ reason: "Diwali", acceptPreorders: false });
    const slots = await t.http.get(`/api/v1/store/slots?date=${date}`).expect(200);
    expect(slots.body.data[0].slots.every((s: { available: boolean; reason?: string }) => !s.available && s.reason === "CLOSED")).toBe(true);
    await t.http.post(`/api/v1/admin/branches/${main.id}/holidays`).set(bearer(owner)).send({ date: "2020-01-01" }).expect(400);
    await t.http.delete(`/api/v1/admin/branches/${main.id}/holidays/${h.id}`).set(bearer(owner)).expect(200);
  });

  it("lists tax rates for the product form", async () => {
    const r = await t.http.get("/api/v1/admin/tax-rates").set(bearer(owner)).expect(200);
    expect(r.body.data.map((x: { name: string }) => x.name)).toContain("GST 5%");
  });
});

describe("product list for staff", () => {
  it("includes the on/off and channel flags, and filters by them", async () => {
    const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `Flags ${uniq()}`, catalogType: "BAKERY" }).expect(201);
    const make = (name: string, extra: Record<string, unknown>) =>
      t.http
        .post("/api/v1/admin/products")
        .set(bearer(owner))
        .send({ categoryId: cat.body.data.id, name, variants: [{ name: "Box", sku: `F-${uniq()}`.toUpperCase(), mrp: "100.00", sellingPrice: "100.00" }], ...extra })
        .expect(201);
    await make("Counter Only Bun", { availableOnline: false });
    await make("Hidden Tart", { isActive: false });

    const all = await t.http.get("/api/v1/admin/products").query({ categoryId: cat.body.data.id, sort: "name" }).set(bearer(owner)).expect(200);
    expect(all.body.data.map((p: { name: string; isActive: boolean; availableOnline: boolean; availableInPos: boolean }) => [p.name, p.isActive, p.availableOnline, p.availableInPos])).toEqual([
      ["Counter Only Bun", true, false, true],
      ["Hidden Tart", false, true, true],
    ]);
    const off = await t.http.get("/api/v1/admin/products").query({ categoryId: cat.body.data.id, status: "inactive" }).set(bearer(owner)).expect(200);
    expect(off.body.data.map((p: { name: string }) => p.name)).toEqual(["Hidden Tart"]);
  });
});
