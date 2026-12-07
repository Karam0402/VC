import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
});
afterAll(() => t.close());

async function category(body: Record<string, unknown> = {}) {
  const r = await t.http
    .post("/api/v1/admin/categories")
    .set(bearer(owner))
    .send({ name: `Cat ${uniq()}`, catalogType: "BAKERY", ...body })
    .expect(201);
  return r.body.data as { id: string; slug: string; catalogType: string };
}

async function product(categoryId: string, body: Record<string, unknown> = {}) {
  const sku = `SKU-${uniq()}`.toUpperCase();
  const r = await t.http
    .post("/api/v1/admin/products")
    .set(bearer(owner))
    .send({
      categoryId,
      name: `Chocolate Truffle Cake ${uniq()}`,
      variants: [
        { name: "500 g", sku: `${sku}-H`, mrp: "550.00", sellingPrice: "499.00" },
        { name: "1 kg", sku: `${sku}-F`, mrp: "1000.00", sellingPrice: "949.00", isDefault: true },
      ],
      addons: [{ groupName: "Extras", name: "Candles", price: "20.00" }],
      images: [{ url: "https://example.com/cake.jpg", storageKey: "dev/cake" }],
      ...body,
    })
    .expect(201);
  return r.body.data;
}

describe("categories", () => {
  it("builds an unlimited tree with display order and public visibility", async () => {
    const parent = await category({ name: `Cakes ${uniq()}`, showOnHome: true });
    const child = await category({ name: "Birthday", parentId: parent.id });
    await category({ name: "Hidden", parentId: parent.id, isActive: false });
    const grandchild = await category({ name: "Kids Theme", parentId: child.id });

    const tree = await t.http.get("/api/v1/categories?catalogType=BAKERY").expect(200);
    const node = tree.body.data.find((c: { id: string }) => c.id === parent.id);
    expect(node.children.map((c: { name: string }) => c.name)).toEqual(["Birthday"]); // inactive hidden
    expect(node.children[0].children[0].id).toBe(grandchild.id);

    const detail = await t.http.get(`/api/v1/categories/${child.slug}`).expect(200);
    expect(detail.body.data.parent.id).toBe(parent.id);
  });

  it("refuses cycles and mixing food with bakery", async () => {
    const a = await category();
    const b = await category({ parentId: a.id });
    const cycle = await t.http.patch(`/api/v1/admin/categories/${a.id}`).set(bearer(owner)).send({ parentId: b.id }).expect(400);
    expect(cycle.body.error.details[0].message).toMatch(/under itself/);
    await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: "Pizza sub", catalogType: "FOOD", parentId: a.id }).expect(400);
  });

  it("reorders siblings", async () => {
    const p = await category();
    const c1 = await category({ parentId: p.id, name: "One" });
    const c2 = await category({ parentId: p.id, name: "Two" });
    await t.http.post("/api/v1/admin/categories/reorder").set(bearer(owner)).send({ ids: [c2.id, c1.id] }).expect(200);
    const tree = await t.http.get("/api/v1/admin/categories").set(bearer(owner)).expect(200);
    const node = tree.body.data.find((c: { id: string }) => c.id === p.id);
    expect(node.children.map((c: { id: string }) => c.id)).toEqual([c2.id, c1.id]);
  });

  it("blocks deleting non-empty categories and frees the slug after delete", async () => {
    const c = await category({ slug: `pastries-${uniq()}` });
    await product(c.id);
    const r = await t.http.delete(`/api/v1/admin/categories/${c.id}`).set(bearer(owner)).expect(409);
    expect(r.body.error.code).toBe("CATEGORY_NOT_EMPTY");
    const empty = await category({ slug: `temp-${uniq()}` });
    await t.http.delete(`/api/v1/admin/categories/${empty.id}`).set(bearer(owner)).expect(204);
    await category({ slug: empty.slug }); // slug reusable
  });

  it("requires categories.manage", async () => {
    const cashier = await createStaff(t, [{ code: "CASHIER" }]);
    await t.http.post("/api/v1/admin/categories").set(bearer(cashier.accessToken)).send({ name: "X", catalogType: "FOOD" }).expect(403);
  });
});

describe("products", () => {
  it("creates a product with variants, add-ons and images and shows it publicly", async () => {
    const c = await category();
    const p = await product(c.id, { dietType: "EGG", hsnCode: "1905", prepTimeMinutes: 45, tags: ["Chocolate"] });
    expect(p).toMatchObject({ catalogType: "BAKERY", kitchenStation: "BAKERY", dietType: "EGG" });
    expect(p.variants.find((v: { isDefault: boolean }) => v.isDefault).name).toBe("1 kg");
    expect(p.variants[0]).toMatchObject({ mrp: "1000.00", sellingPrice: "949.00", discountPercent: 5, costPrice: null });

    const pub = await t.http.get(`/api/v1/products/${p.slug}`).expect(200);
    expect(pub.body.data).toMatchObject({ addons: [{ name: "Candles", price: "20.00" }], availability: { available: true }, tags: ["chocolate"] });
    expect(pub.body.data.variants[0]).not.toHaveProperty("costPrice");
    expect(pub.body.data.images[0]).not.toHaveProperty("storageKey");
  });

  it("validates prices, SKUs and duplicate SKUs", async () => {
    const c = await category();
    const bad = await t.http
      .post("/api/v1/admin/products")
      .set(bearer(owner))
      .send({ categoryId: c.id, name: "Bad", variants: [{ name: "x", sku: "BAD-1", mrp: "100", sellingPrice: "150" }] })
      .expect(400);
    expect(bad.body.error.details[0].path).toContain("sellingPrice");
    const p = await product(c.id);
    const dup = await t.http
      .post("/api/v1/admin/products")
      .set(bearer(owner))
      .send({ categoryId: c.id, name: "Dup", variants: [{ name: "x", sku: p.variants[0].sku, mrp: "100", sellingPrice: "90" }] })
      .expect(409);
    expect(dup.body.error.code).toBe("DUPLICATE");
  });

  it("needs products.price to change prices, and audits price changes", async () => {
    const c = await category();
    const p = await product(c.id);
    const v = p.variants[0];
    const manager = await createStaff(t, [{ code: "STORE_MANAGER" }]); // products.update but not products.price
    await t.http.patch(`/api/v1/admin/products/${p.id}/variants/${v.id}`).set(bearer(manager.accessToken)).send({ sellingPrice: "1.00" }).expect(403);
    await t.http.patch(`/api/v1/admin/products/${p.id}/variants/${v.id}`).set(bearer(manager.accessToken)).send({ name: "1 kg (serves 8)" }).expect(200);
    await t.http.patch(`/api/v1/admin/products/${p.id}/variants/${v.id}`).set(bearer(owner)).send({ sellingPrice: "899.00" }).expect(200);
    const log = await t.prisma.auditLog.findFirst({ where: { action: "product.price_change", entityId: v.id } });
    expect(log?.before).toMatchObject({ sellingPrice: "949.00" });
  });

  it("keeps exactly one default variant and never deletes the last one", async () => {
    const c = await category();
    const p = await product(c.id);
    const [def, other] = [p.variants[0], p.variants[1]];
    await t.http.delete(`/api/v1/admin/products/${p.id}/variants/${def.id}`).set(bearer(owner)).expect(204);
    let detail = await t.http.get(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).expect(200);
    expect(detail.body.data.variants).toHaveLength(1);
    expect(detail.body.data.variants[0]).toMatchObject({ id: other.id, isDefault: true });
    const last = await t.http.delete(`/api/v1/admin/products/${p.id}/variants/${other.id}`).set(bearer(owner)).expect(409);
    expect(last.body.error.code).toBe("LAST_VARIANT");
    // SKU of the deleted variant can be reused
    await t.http.post(`/api/v1/admin/products/${p.id}/variants`).set(bearer(owner)).send({ name: "Reuse", sku: def.sku, mrp: "10", sellingPrice: "10" }).expect(201);
    detail = await t.http.get(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).expect(200);
    expect(detail.body.data.variants.filter((v: { isDefault: boolean }) => v.isDefault)).toHaveLength(1);
  });

  it("enables, disables and soft-deletes products", async () => {
    const c = await category();
    const p = await product(c.id);
    await t.http.post(`/api/v1/admin/products/${p.id}/toggle`).set(bearer(owner)).send({ isActive: false }).expect(200);
    await t.http.get(`/api/v1/products/${p.slug}`).expect(404);
    await t.http.post(`/api/v1/admin/products/${p.id}/toggle`).set(bearer(owner)).send({ isActive: true }).expect(200);
    await t.http.get(`/api/v1/products/${p.slug}`).expect(200);
    await t.http.delete(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).expect(204);
    await t.http.get(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).expect(404);
    const row = await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.deletedAt).not.toBeNull();
  });

  it("moves catalogue type and kitchen station with the category", async () => {
    const bakery = await category();
    const food = await category({ catalogType: "FOOD" });
    const p = await product(bakery.id);
    const r = await t.http.patch(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).send({ categoryId: food.id }).expect(200);
    expect(r.body.data).toMatchObject({ catalogType: "FOOD", kitchenStation: "FOOD_KITCHEN" });
  });

  it("manages add-ons and images (one primary image)", async () => {
    const c = await category();
    const p = await product(c.id);
    const addon = await t.http.post(`/api/v1/admin/products/${p.id}/addons`).set(bearer(owner)).send({ name: "Extra cheese", price: "40" }).expect(201);
    await t.http.patch(`/api/v1/admin/products/${p.id}/addons/${addon.body.data.id}`).set(bearer(owner)).send({ price: "45.00" }).expect(200);
    await t.http.delete(`/api/v1/admin/products/${p.id}/addons/${addon.body.data.id}`).set(bearer(owner)).expect(204);
    const img = await t.http.post(`/api/v1/admin/products/${p.id}/images`).set(bearer(owner)).send({ url: "https://example.com/2.jpg", storageKey: "dev/2", isPrimary: true }).expect(201);
    let detail = await t.http.get(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).expect(200);
    expect(detail.body.data.images.filter((i: { isPrimary: boolean }) => i.isPrimary).map((i: { id: string }) => i.id)).toEqual([img.body.data.id]);
    expect(detail.body.data.addons.find((a: { name: string }) => a.name === "Extra cheese")).toBeUndefined();
    await t.http.delete(`/api/v1/admin/products/${p.id}/images/${img.body.data.id}`).set(bearer(owner)).expect(204);
    detail = await t.http.get(`/api/v1/admin/products/${p.id}`).set(bearer(owner)).expect(200);
    expect(detail.body.data.images).toHaveLength(1);
    expect(detail.body.data.images[0].isPrimary).toBe(true);
    await t.http.post(`/api/v1/admin/products/${p.id}/images`).set(bearer(owner)).send({ url: "http://insecure.example.com/x.jpg", storageKey: "x" }).expect(400);
  });

  it("applies availability rules, sold-out and daily limits", async () => {
    const c = await category();
    const p = await product(c.id);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
    const r = await t.http
      .put(`/api/v1/admin/products/${p.id}/availability`)
      .set(bearer(owner))
      .send({ rules: [{ dayOfWeek: null, dailyLimit: 20 }], outOfStockUntil: tomorrow })
      .expect(200);
    expect(r.body.data.now).toMatchObject({ available: false, reason: "SOLD_OUT" });
    expect(r.body.data.rules[0].dailyLimit).toBe(20);
    const pub = await t.http.get(`/api/v1/products/${p.slug}`).expect(200);
    expect(pub.body.data.availability.reason).toBe("SOLD_OUT");
    await t.http.put(`/api/v1/admin/products/${p.id}/availability`).set(bearer(owner)).send({ rules: [], outOfStockUntil: null }).expect(200);
    expect((await t.http.get(`/api/v1/products/${p.slug}`).expect(200)).body.data.availability.available).toBe(true);
    await t.http
      .put(`/api/v1/admin/products/${p.id}/availability`)
      .set(bearer(owner))
      .send({ rules: [{ dayOfWeek: 1 }, { dayOfWeek: 1 }] })
      .expect(400);
  });
});

describe("public listing and search", () => {
  let cat: { id: string; slug: string };
  let slugs: Record<string, string>;
  beforeAll(async () => {
    cat = await category({ name: `Search ${uniq()}` });
    const sub = await category({ parentId: cat.id });
    const mk = async (name: string, price: string, extra: Record<string, unknown> = {}, cid = cat.id) => {
      const sku = `S-${uniq()}`.toUpperCase();
      const r = await t.http
        .post("/api/v1/admin/products")
        .set(bearer(owner))
        .send({ categoryId: cid, name, variants: [{ name: "Std", sku, mrp: price, sellingPrice: price }], ...extra })
        .expect(201);
      return r.body.data.slug as string;
    };
    slugs = {
      truffle: await mk("Zebra Truffle Gateau", "800", { isFeatured: true }),
      velvet: await mk("Zebra Red Velvet Pastry", "120", { dietType: "EGG" }, sub.id),
      cookie: await mk("Zebra Oat Cookie", "60", { tags: ["healthy"] }),
      hidden: await mk("Zebra Hidden", "10", { availableOnline: false }),
    };
  });

  it("filters by category including subcategories, diet, tag and price", async () => {
    const all = await t.http.get(`/api/v1/products?category=${cat.slug}`).expect(200);
    expect(all.body.meta.total).toBe(3); // hidden (not online) excluded, subcategory included
    const egg = await t.http.get(`/api/v1/products?category=${cat.slug}&diet=EGG`).expect(200);
    expect(egg.body.data.map((p: { slug: string }) => p.slug)).toEqual([slugs.velvet]);
    const tag = await t.http.get(`/api/v1/products?category=${cat.slug}&tag=healthy`).expect(200);
    expect(tag.body.data[0].slug).toBe(slugs.cookie);
    const cheap = await t.http.get(`/api/v1/products?category=${cat.slug}&maxPrice=150&sort=price`).expect(200);
    expect(cheap.body.data.map((p: { priceFrom: string }) => p.priceFrom)).toEqual(["60.00", "120.00"]);
  });

  it("sorts by price descending and paginates", async () => {
    const r = await t.http.get(`/api/v1/products?category=${cat.slug}&sort=-price&pageSize=2&page=1`).expect(200);
    expect(r.body.data.map((p: { slug: string }) => p.slug)).toEqual([slugs.truffle, slugs.velvet]);
    expect(r.body.meta).toMatchObject({ total: 3, totalPages: 2 });
  });

  it("finds products despite typos", async () => {
    const r = await t.http.get("/api/v1/products?q=zebra%20truffel%20gatteau").expect(200);
    expect(r.body.data[0]?.slug).toBe(slugs.truffle);
    const exact = await t.http.get("/api/v1/products?q=red%20velvet").expect(200);
    expect(exact.body.data.map((p: { slug: string }) => p.slug)).toContain(slugs.velvet);
  });

  it("lets admins see offline and inactive products", async () => {
    const r = await t.http.get(`/api/v1/admin/products?categoryId=${cat.id}`).set(bearer(owner)).expect(200);
    expect(r.body.meta.total).toBe(4);
  });
});

describe("home feed, cake options and banners", () => {
  it("serves the home feed from cache and refreshes it after edits", async () => {
    const before = await t.http.get("/api/v1/home").expect(200);
    expect(before.body.data).toHaveProperty("bestSellers");
    expect(before.body.data.categories.bakery.length).toBeGreaterThan(0);
    const c = await category();
    const p = await product(c.id, { isFeatured: true, isRecommended: true });
    const after = await t.http.get("/api/v1/home").expect(200);
    expect(after.body.data.featured.map((x: { id: string }) => x.id)).toContain(p.id);
    expect(after.body.data.recommended.map((x: { id: string }) => x.id)).toContain(p.id);
    expect(after.body.data.newArrivals.map((x: { id: string }) => x.id)).toContain(p.id);
  });

  it("shows only live banners", async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const live = await t.http.post("/api/v1/admin/banners").set(bearer(owner)).send({ title: "Diwali Specials", imageUrl: "https://example.com/d.jpg", placement: "FESTIVAL", startsAt: past, endsAt: future }).expect(201);
    const expired = await t.http.post("/api/v1/admin/banners").set(bearer(owner)).send({ title: "Old offer", imageUrl: "https://example.com/o.jpg", startsAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), endsAt: past }).expect(201);
    const home = await t.http.get("/api/v1/home").expect(200);
    expect(home.body.data.banners.festival.map((b: { id: string }) => b.id)).toContain(live.body.data.id);
    const ids = (await t.http.get("/api/v1/banners").expect(200)).body.data.map((b: { id: string }) => b.id);
    expect(ids).not.toContain(expired.body.data.id);
    await t.http.post("/api/v1/admin/banners").set(bearer(owner)).send({ title: "Bad", imageUrl: "https://example.com/b.jpg", startsAt: future, endsAt: past }).expect(400);
  });

  it("manages cake options and attaches them to custom cakes", async () => {
    const opt = await t.http.post("/api/v1/admin/cake-options").set(bearer(owner)).send({ type: "FLAVOUR", name: `Rasmalai ${uniq()}`, pricePerKg: "900.00" }).expect(201);
    const grouped = await t.http.get("/api/v1/cake-options").expect(200);
    expect(grouped.body.data.FLAVOUR.map((o: { id: string }) => o.id)).toContain(opt.body.data.id);
    expect(grouped.body.data.WEIGHT[0]).toHaveProperty("weightKg");
    await t.http.post("/api/v1/admin/cake-options").set(bearer(owner)).send({ type: "WEIGHT", name: "7 kg" }).expect(400);

    const c = await category();
    const cake = await product(c.id, { isCustomCake: true, advanceOrderHours: 24 });
    const detail = await t.http.get(`/api/v1/products/${cake.slug}`).expect(200);
    expect(detail.body.data.cakeOptions.length).toBeGreaterThan(20);
    expect(detail.body.data.advanceOrderHours).toBe(24);

    await t.http.delete(`/api/v1/admin/cake-options/${opt.body.data.id}`).set(bearer(owner)).expect(204);
    const again = await t.http.get("/api/v1/cake-options").expect(200);
    expect(again.body.data.FLAVOUR.map((o: { id: string }) => o.id)).not.toContain(opt.body.data.id);
  });
});

describe("reviews", () => {
  async function deliveredOrderFor(customerId: string, variantId: string, status: "DELIVERED" | "PREPARING" = "DELIVERED") {
    const branch = await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } });
    const order = await t.prisma.order.create({
      data: {
        orderNumber: `T-${uniq()}`.slice(0, 24),
        branchId: branch.id,
        customerId,
        channel: "WEB",
        fulfillmentType: "PICKUP",
        status,
        paymentProvider: "STORE",
        subtotal: "100",
        taxableAmount: "95.24",
        grandTotal: "100",
        idempotencyKey: `idem-${uniq()}`,
        items: {
          create: {
            productVariantId: variantId,
            productName: "x",
            variantName: "x",
            sku: "X",
            catalogType: "BAKERY",
            kitchenStation: "BAKERY",
            quantity: 1,
            unitPrice: "100",
            lineSubtotal: "100",
            taxRate: "5",
            taxableAmount: "95.24",
            lineTotal: "100",
          },
        },
      },
      include: { items: true },
    });
    return order.items[0]!.id;
  }

  it("accepts verified-purchase reviews only, moderates them and updates the rating", async () => {
    const c = await category();
    const p = await product(c.id);
    const a = await signUpCustomer(t);
    const b = await signUpCustomer(t);
    const itemA = await deliveredOrderFor(a.user.id, p.variants[0].id);
    const itemB = await deliveredOrderFor(b.user.id, p.variants[0].id);
    const pending = await deliveredOrderFor(b.user.id, p.variants[0].id, "PREPARING");

    await t.http.post(`/api/v1/products/${p.id}/reviews`).set(bearer(b.accessToken)).send({ orderItemId: itemA, rating: 5 }).expect(404); // not their order
    const notYet = await t.http.post(`/api/v1/products/${p.id}/reviews`).set(bearer(b.accessToken)).send({ orderItemId: pending, rating: 5 }).expect(422);
    expect(notYet.body.error.code).toBe("ORDER_NOT_DELIVERED");

    const ra = await t.http.post(`/api/v1/products/${p.id}/reviews`).set(bearer(a.accessToken)).send({ orderItemId: itemA, rating: 5, comment: "Lovely" }).expect(201);
    const rb = await t.http.post(`/api/v1/products/${p.id}/reviews`).set(bearer(b.accessToken)).send({ orderItemId: itemB, rating: 2 }).expect(201);
    await t.http.post(`/api/v1/products/${p.id}/reviews`).set(bearer(a.accessToken)).send({ orderItemId: itemA, rating: 4 }).expect(409);

    expect((await t.http.get(`/api/v1/products/${p.id}/reviews`).expect(200)).body.meta.total).toBe(0); // pending reviews hidden

    await t.http.patch(`/api/v1/admin/reviews/${ra.body.data.id}`).set(bearer(owner)).send({ status: "APPROVED", adminReply: "Thank you!" }).expect(200);
    await t.http.patch(`/api/v1/admin/reviews/${rb.body.data.id}`).set(bearer(owner)).send({ status: "APPROVED" }).expect(200);
    let pub = await t.http.get(`/api/v1/products/${p.slug}`).expect(200);
    expect(pub.body.data.rating).toEqual({ average: 3.5, count: 2 });
    await t.http.patch(`/api/v1/admin/reviews/${rb.body.data.id}`).set(bearer(owner)).send({ status: "REJECTED" }).expect(200);
    pub = await t.http.get(`/api/v1/products/${p.slug}`).expect(200);
    expect(pub.body.data.rating).toEqual({ average: 5, count: 1 });

    const list = await t.http.get(`/api/v1/products/${p.id}/reviews`).expect(200);
    expect(list.body.data[0]).toMatchObject({ rating: 5, adminReply: "Thank you!", verifiedPurchase: true, customerName: "Test C." });
    expect(list.body.meta.distribution).toEqual({ 5: 1, 4: 0, 3: 0, 2: 0, 1: 0 });
  });

  it("does not let staff post customer reviews", async () => {
    const staff = await createStaff(t, [{ code: "CASHIER" }]);
    const c = await category();
    const p = await product(c.id);
    await t.http.post(`/api/v1/products/${p.id}/reviews`).set(bearer(staff.accessToken)).send({ orderItemId: p.id, rating: 5 }).expect(403);
  });
});

describe("image uploads", () => {
  let cloud: TestApp;
  beforeAll(async () => {
    cloud = await createTestApp({ env: { CLOUDINARY_URL: "cloudinary://123456:topsecret@demo-cloud" } });
  });
  afterAll(() => cloud.close());

  it("signs uploads server-side without exposing the secret", async () => {
    const token = await loginOwner(cloud);
    const r = await cloud.http.post("/api/v1/uploads/sign").set(bearer(token)).send({ purpose: "PRODUCT_IMAGE", contentType: "image/webp", sizeBytes: 200_000 }).expect(200);
    const { fields, uploadUrl, storageKey } = r.body.data;
    expect(uploadUrl).toBe("https://api.cloudinary.com/v1_1/demo-cloud/image/upload");
    expect(JSON.stringify(r.body)).not.toContain("topsecret");
    const toSign = `allowed_formats=${fields.allowed_formats}&folder=${fields.folder}&public_id=${fields.public_id}&timestamp=${fields.timestamp}`;
    expect(fields.signature).toBe(createHash("sha1").update(toSign + "topsecret").digest("hex"));
    expect(storageKey).toBe(`erp/products/${fields.public_id}`);
  });

  it("enforces upload permissions, type and size", async () => {
    const customer = await signUpCustomer(cloud);
    await cloud.http.post("/api/v1/uploads/sign").set(bearer(customer.accessToken)).send({ purpose: "PRODUCT_IMAGE", contentType: "image/png", sizeBytes: 1000 }).expect(403);
    await cloud.http.post("/api/v1/uploads/sign").set(bearer(customer.accessToken)).send({ purpose: "CAKE_REFERENCE", contentType: "image/png", sizeBytes: 1000 }).expect(200);
    await cloud.http.post("/api/v1/uploads/sign").set(bearer(customer.accessToken)).send({ purpose: "CAKE_REFERENCE", contentType: "application/pdf", sizeBytes: 1000 }).expect(400);
    await cloud.http.post("/api/v1/uploads/sign").set(bearer(customer.accessToken)).send({ purpose: "CAKE_REFERENCE", contentType: "image/png", sizeBytes: 6 * 1024 * 1024 }).expect(400);
  });

  it("only accepts product images stored in our Cloudinary folder", async () => {
    const token = await loginOwner(cloud);
    const c = await cloud.http.post("/api/v1/admin/categories").set(bearer(token)).send({ name: `Up ${uniq()}`, catalogType: "FOOD" }).expect(201);
    const base = { categoryId: c.body.data.id, name: "Img test", variants: [{ name: "x", sku: `U-${uniq()}`.toUpperCase(), mrp: "10", sellingPrice: "10" }] };
    await cloud.http.post("/api/v1/admin/products").set(bearer(token)).send({ ...base, images: [{ url: "https://evil.example.com/x.jpg", storageKey: "erp/products/x" }] }).expect(400);
    await cloud.http
      .post("/api/v1/admin/products")
      .set(bearer(token))
      .send({ ...base, images: [{ url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/erp/products/abc.webp", storageKey: "erp/products/abc" }] })
      .expect(201);
  });

  it("reports when uploads are not configured", async () => {
    const r = await t.http.post("/api/v1/uploads/sign").set(bearer(owner)).send({ purpose: "BANNER", contentType: "image/png", sizeBytes: 10 }).expect(503);
    expect(r.body.error.code).toBe("UPLOADS_NOT_CONFIGURED");
  });
});

describe("OpenAPI", () => {
  it("documents request bodies from the zod schemas", async () => {
    const doc = (await t.http.get("/api/docs-json").expect(200)).body;
    const body = doc.paths["/api/v1/admin/products"].post.requestBody.content["application/json"].schema;
    expect(body.required).toEqual(expect.arrayContaining(["categoryId", "name", "variants"]));
    expect(doc.paths["/api/v1/auth/login"].post.requestBody).toBeDefined();
  });
});
