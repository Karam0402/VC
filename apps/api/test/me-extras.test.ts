import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bearer, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
});
afterAll(() => t.close());

async function product(extra: Record<string, unknown> = {}) {
  const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `Cat ${uniq()}`, catalogType: "BAKERY" }).expect(201);
  const sku = `SKU-${uniq()}`.toUpperCase();
  const r = await t.http
    .post("/api/v1/admin/products")
    .set(bearer(owner))
    .send({ categoryId: cat.body.data.id, name: `Plum Cake ${uniq()}`, variants: [{ name: "500 g", sku, mrp: "400.00", sellingPrice: "350.00" }], ...extra })
    .expect(201);
  return r.body.data as { id: string; slug: string };
}

describe("wishlist", () => {
  it("adds, lists, de-duplicates and removes products", async () => {
    const c = await signUpCustomer(t);
    const p1 = await product();
    const p2 = await product();
    await t.http.put(`/api/v1/me/wishlist/${p1.id}`).set(bearer(c.accessToken)).expect(204);
    await t.http.put(`/api/v1/me/wishlist/${p2.id}`).set(bearer(c.accessToken)).expect(204);
    await t.http.put(`/api/v1/me/wishlist/${p1.id}`).set(bearer(c.accessToken)).expect(204);
    let list = await t.http.get("/api/v1/me/wishlist").set(bearer(c.accessToken)).expect(200);
    expect(list.body.data.map((p: { id: string }) => p.id)).toEqual([p2.id, p1.id]);
    expect(list.body.data[0]).toMatchObject({ priceFrom: "350.00", sellingPrice: "350.00" });

    await t.http.delete(`/api/v1/me/wishlist/${p2.id}`).set(bearer(c.accessToken)).expect(204);
    list = await t.http.get("/api/v1/me/wishlist").set(bearer(c.accessToken)).expect(200);
    expect(list.body.data).toHaveLength(1);
  });

  it("rejects unknown or hidden products and staff accounts", async () => {
    const c = await signUpCustomer(t);
    await t.http.put("/api/v1/me/wishlist/0190a000-0000-7000-8000-000000000000").set(bearer(c.accessToken)).expect(404);
    const hidden = await product({ availableOnline: false });
    await t.http.put(`/api/v1/me/wishlist/${hidden.id}`).set(bearer(c.accessToken)).expect(404);
    const p = await product();
    await t.http.put(`/api/v1/me/wishlist/${p.id}`).set(bearer(owner)).expect(403);
  });
});

describe("recently viewed", () => {
  it("records product views for signed-in customers, newest first, without duplicates", async () => {
    const c = await signUpCustomer(t);
    const p1 = await product();
    const p2 = await product();
    await t.http.get(`/api/v1/products/${p1.slug}`).set(bearer(c.accessToken)).expect(200);
    await t.http.get(`/api/v1/products/${p2.slug}`).set(bearer(c.accessToken)).expect(200);
    await t.http.get(`/api/v1/products/${p1.slug}`).set(bearer(c.accessToken)).expect(200);
    await t.http.get(`/api/v1/products/${p2.slug}`).expect(200); // anonymous view is not recorded anywhere

    const r = await t.http.get("/api/v1/me/recently-viewed").set(bearer(c.accessToken)).expect(200);
    expect(r.body.data.map((p: { id: string }) => p.id)).toEqual([p1.id, p2.id]);

    await t.http.delete("/api/v1/me/recently-viewed").set(bearer(c.accessToken)).expect(204);
    const empty = await t.http.get("/api/v1/me/recently-viewed").set(bearer(c.accessToken)).expect(200);
    expect(empty.body.data).toEqual([]);
  });
});

describe("loyalty and referral", () => {
  it("shows balance, history and referral details", async () => {
    const a = await signUpCustomer(t);
    const loyalty = await t.http.get("/api/v1/me/loyalty").set(bearer(a.accessToken)).expect(200);
    expect(loyalty.body.data).toMatchObject({ balance: 0, transactions: [] });
    expect(loyalty.body.meta.total).toBe(0);

    const ref = await t.http.get("/api/v1/me/referral").set(bearer(a.accessToken)).expect(200);
    expect(ref.body.data.code).toMatch(/^[A-Z0-9]{6,}$/);
    expect(ref.body.data.friends).toEqual([]);
  });
});

describe("push device tokens", () => {
  it("registers, moves between accounts and removes a token", async () => {
    const a = await signUpCustomer(t);
    const b = await signUpCustomer(t);
    const token = `fcm-${uniq()}-${"x".repeat(40)}`;
    await t.http.post("/api/v1/me/devices").set(bearer(a.accessToken)).send({ token, platform: "ANDROID" }).expect(204);
    await t.http.post("/api/v1/me/devices").set(bearer(b.accessToken)).send({ token, platform: "ANDROID" }).expect(204);
    const row = await t.prisma.deviceToken.findUniqueOrThrow({ where: { token } });
    expect(row.userId).toBe(b.user.id);
    await t.http.delete(`/api/v1/me/devices/${token}`).set(bearer(a.accessToken)).expect(204);
    expect(await t.prisma.deviceToken.count({ where: { token } })).toBe(1); // a cannot remove b's token
    await t.http.delete(`/api/v1/me/devices/${token}`).set(bearer(b.accessToken)).expect(204);
    expect(await t.prisma.deviceToken.count({ where: { token } })).toBe(0);
    await t.http.post("/api/v1/me/devices").set(bearer(a.accessToken)).send({ token: "short", platform: "ANDROID" }).expect(400);
  });
});
