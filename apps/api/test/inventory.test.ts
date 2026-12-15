import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
let branchId: string;
let gst5: string;
let keeper: { userId: string; accessToken: string };
let cashier: { userId: string; accessToken: string };
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);

async function rawItem(extra: Record<string, unknown> = {}) {
  const r = await t.http
    .post("/api/v1/inventory/items")
    .set(bearer(keeper.accessToken))
    .send({ kind: "RAW_MATERIAL", name: `Butter ${uniq()}`, sku: `RM-${uniq()}`.toUpperCase(), unit: "KILOGRAM", reorderLevel: "5", isPerishable: true, category: "Dairy", ...extra })
    .expect(201);
  return r.body.data as { id: string; name: string; sku: string };
}

function adjust(itemId: string, body: Record<string, unknown>, token = keeper.accessToken) {
  return t.http.post("/api/v1/inventory/adjustments").set(bearer(token)).send({ inventoryItemId: itemId, reason: "Opening stock", ...body });
}

async function trackedProduct(price = "40.00") {
  const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `Inv ${uniq()}`, catalogType: "BAKERY" }).expect(201);
  const r = await t.http
    .post("/api/v1/admin/products")
    .set(bearer(owner))
    .send({ categoryId: cat.body.data.id, taxRateId: gst5, name: `Croissant ${uniq()}`, prepTimeMinutes: 0, variants: [{ name: "Piece", sku: `CR-${uniq()}`.toUpperCase(), mrp: price, sellingPrice: price, trackStock: true }] })
    .expect(201);
  const variantId = r.body.data.variants[0].id as string;
  const item = await t.prisma.inventoryItem.findUniqueOrThrow({ where: { productVariantId: variantId } });
  return { productId: r.body.data.id as string, variantId, itemId: item.id };
}

async function onHand(itemId: string, branch = branchId) {
  const l = await t.prisma.stockLevel.findUnique({ where: { branchId_inventoryItemId: { branchId: branch, inventoryItemId: itemId } } });
  return l ? Number(l.quantityOnHand) : 0;
}

async function openShift(token: string) {
  const code = `I${uniq()}`.slice(0, 16).toUpperCase();
  const term = await t.prisma.posTerminal.create({ data: { branchId, code, name: `Till ${code}` } });
  return (await t.http.post("/api/v1/pos/sessions").set(bearer(token)).send({ terminalId: term.id, openingCash: "500.00" }).expect(201)).body.data.id as string;
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  branchId = (await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })).id;
  gst5 = (await t.prisma.taxRate.findFirstOrThrow({ where: { name: "GST 5%" } })).id;
  keeper = await createStaff(t, [{ code: "INVENTORY_MANAGER" }]);
  cashier = await createStaff(t, [{ code: "CASHIER" }]);
  await t.http.patch("/api/v1/admin/store").set(bearer(owner)).send({ latitude: 18.5204, longitude: 73.8567, acceptsOnlineOrders: true, deliveryEnabled: true, pickupEnabled: true, deliveryRadiusKm: 10, minOrderValue: "0.00", pickupLeadMinutes: 0 }).expect(200);
  await t.http.put("/api/v1/admin/store/hours").set(bearer(owner)).send({ days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "00:00", closesAt: "23:59" })) }).expect(200);
  const settings = await t.prisma.businessSettings.findFirstOrThrow();
  await t.prisma.businessSettings.update({ where: { id: settings.id }, data: { paymentConfig: JSON.stringify({ cod: true, online: true }), pricesIncludeTax: true } });
});
afterAll(() => t.close());

describe("stock items and adjustments", () => {
  it("changes only the fields an edit sends", async () => {
    const butter = await rawItem({ reorderLevel: "5", isPerishable: true, nearExpiryHours: 48, containsEgg: true });
    const r = await t.http.patch(`/api/v1/inventory/items/${butter.id}`).set(bearer(keeper.accessToken)).send({ name: "Renamed butter" }).expect(200);
    expect(r.body.data).toMatchObject({ name: "Renamed butter", reorderLevel: "5", isPerishable: true, nearExpiryHours: 48 });
    expect(r.body.data.ingredient.containsEgg).toBe(true);
  });

  it("adds raw materials, takes opening stock into dated batches and flags low stock", async () => {
    const butter = await rawItem();
    await t.http.post("/api/v1/inventory/items").set(bearer(keeper.accessToken)).send({ kind: "RAW_MATERIAL", name: "Copy", sku: butter.sku, unit: "GRAM" }).expect(409);
    await adjust(butter.id, { direction: "IN", quantity: "3", opening: true, unitCost: "450", batch: { expiresAt: isoDay(10) } }).expect(201);

    const list = await t.http.get("/api/v1/inventory/items").query({ q: butter.sku }).set(bearer(keeper.accessToken)).expect(200);
    expect(list.body.data[0]).toMatchObject({ onHand: "3", available: "3", low: true, unitLabel: "kg", averageCost: "450.0000", stockValue: "1350.00" });
    expect(list.body.meta.lowCount).toBeGreaterThanOrEqual(1);

    await adjust(butter.id, { direction: "IN", quantity: "4", unitCost: "500", batch: { expiresAt: isoDay(20) } }).expect(201);
    const d = await t.http.get(`/api/v1/inventory/items/${butter.id}`).set(bearer(keeper.accessToken)).expect(200);
    expect(d.body.data).toMatchObject({ onHand: "7", low: false });
    // Weighted average: (3 × 450 + 4 × 500) / 7
    expect(Number(d.body.data.averageCost)).toBeCloseTo(478.5714, 3);
    expect(d.body.data.batches).toHaveLength(2);
    expect(d.body.data.movements[0]).toMatchObject({ type: "ADJUSTMENT_IN", quantity: "4", balanceAfter: "7" });
  });

  it("refuses to go below zero and checks permissions", async () => {
    const flour = await rawItem({ isPerishable: false, unit: "KILOGRAM" });
    await adjust(flour.id, { direction: "IN", quantity: "2" }).expect(201);
    const r = await adjust(flour.id, { direction: "OUT", quantity: "3", reason: "Spilt" }).expect(422);
    expect(r.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(r.body.error.message).toMatch(/Only 2 kg/);
    await adjust(flour.id, { direction: "IN", quantity: "1" }, cashier.accessToken).expect(403);
    await t.http.get("/api/v1/inventory/items").set(bearer(cashier.accessToken)).expect(403);
  });

  it("uses the batch that expires first, skips expired stock, and writes expired batches off", async () => {
    const cream = await rawItem({ unit: "LITRE" });
    await adjust(cream.id, { direction: "IN", quantity: "5", unitCost: "200", batch: { batchNumber: "LATE", expiresAt: isoDay(9) } }).expect(201);
    await adjust(cream.id, { direction: "IN", quantity: "2", unitCost: "180", batch: { batchNumber: "SOON", expiresAt: isoDay(2) } }).expect(201);
    await adjust(cream.id, { direction: "IN", quantity: "1", unitCost: "150", batch: { batchNumber: "OLD", expiresAt: isoDay(-1) } }).expect(201);

    const list = await t.http.get("/api/v1/inventory/items").query({ q: cream.sku }).set(bearer(keeper.accessToken)).expect(200);
    expect(list.body.data[0]).toMatchObject({ onHand: "8", available: "7", expired: "1" });

    await t.http.post("/api/v1/inventory/wastage").set(bearer(keeper.accessToken)).send({ inventoryItemId: cream.id, quantity: "3", reason: "SPILLAGE" }).expect(201);
    const after = await t.prisma.stockBatch.findMany({ where: { inventoryItemId: cream.id }, orderBy: { batchNumber: "asc" } });
    const left = Object.fromEntries(after.map((b) => [b.batchNumber, Number(b.quantityRemaining)]));
    // Wastage takes unusable stock first (the expired litre), then the batch expiring soonest.
    expect(left).toEqual({ LATE: 5, OLD: 0, SOON: 0 });
    const w = await t.prisma.productionWastage.findFirstOrThrow({ where: { inventoryItemId: cream.id } });
    expect(Number(w.costAmount)).toBe(150 + 2 * 180);

    await adjust(cream.id, { direction: "IN", quantity: "1", batch: { batchNumber: "OLD2", expiresAt: isoDay(-2) } }).expect(201);
    const exp = await t.http.get("/api/v1/inventory/expiring").set(bearer(keeper.accessToken)).expect(200);
    const old = exp.body.data.find((b: { batchNumber: string; item: { id: string } }) => b.batchNumber === "OLD2" && b.item.id === cream.id);
    expect(old).toMatchObject({ expired: true, remaining: "1" });
    const late = await t.prisma.stockBatch.findFirstOrThrow({ where: { inventoryItemId: cream.id, batchNumber: "LATE" } });
    await t.http.post(`/api/v1/inventory/batches/${late.id}/write-off`).set(bearer(keeper.accessToken)).send({}).expect(422);
    await t.http.post(`/api/v1/inventory/batches/${old.id}/write-off`).set(bearer(keeper.accessToken)).send({}).expect(200);
    expect(await onHand(cream.id)).toBe(5);
  });

  it("posts the difference from a physical count", async () => {
    const sugar = await rawItem({ isPerishable: false });
    await adjust(sugar.id, { direction: "IN", quantity: "10" }).expect(201);
    const r = await t.http.post("/api/v1/inventory/counts").set(bearer(keeper.accessToken)).send({ inventoryItemId: sugar.id, countedQuantity: "8.5", reason: "Month-end count" }).expect(201);
    expect(r.body.data.difference).toBe("-1.5");
    expect(r.body.data.item.onHand).toBe("8.5");
    const moves = await t.http.get("/api/v1/inventory/movements").query({ itemId: sugar.id }).set(bearer(keeper.accessToken)).expect(200);
    expect(moves.body.data[0]).toMatchObject({ type: "ADJUSTMENT_OUT", quantity: "-1.5", reason: "Stock count: Month-end count" });
  });
});

describe("selling items that track stock", () => {
  it("takes counter sales off the shelf, refuses more than is there, and puts cancelled bills back", async () => {
    const p = await trackedProduct();
    const session = await openShift(cashier.accessToken);
    const sell = (quantity: number, key = randomUUID()) =>
      t.http.post("/api/v1/pos/sales").set(bearer(cashier.accessToken)).set("Idempotency-Key", key).send({ sessionId: session, items: [{ variantId: p.variantId, quantity }], payments: [{ method: "CASH", amount: (40 * quantity).toFixed(2) }] });

    const none = await sell(1).expect(422);
    expect(none.body.error.message).toMatch(/sold out/);
    await adjust(p.itemId, { direction: "IN", quantity: "5", reason: "Morning bake", batch: { expiresAt: isoDay(1) } }).expect(201);

    const cat = await t.http.get("/api/v1/pos/catalog").set(bearer(cashier.accessToken)).expect(200);
    expect(cat.body.data.products.find((x: { id: string }) => x.id === p.productId).variants[0].stock).toBe(5);

    const key = randomUUID();
    const s1 = await sell(3, key).expect(201);
    await sell(3, key).expect(201); // same key: replay, no second deduction
    expect(await onHand(p.itemId)).toBe(2);
    const short = await sell(3).expect(422);
    expect(short.body.error.message).toMatch(/Only 2 ×/);

    const mgr = await createStaff(t, [{ code: "STORE_MANAGER" }]);
    // Cashiers can't cancel on their own: a manager approves with their PIN.
    await t.http.put("/api/v1/pos/my-pin").set(bearer(mgr.accessToken)).send({ pin: "6150", currentPassword: "StaffPass1" }).expect(204);
    await t.http.post(`/api/v1/pos/sales/${s1.body.data.id}/cancel`).set(bearer(cashier.accessToken)).send({ reason: "Rang up twice", approverPin: "6150" }).expect(200);
    expect(await onHand(p.itemId)).toBe(5);
  });

  it("never sells the last piece twice when two tills ring it up at once", async () => {
    const p = await trackedProduct();
    await adjust(p.itemId, { direction: "IN", quantity: "1", reason: "Last one" }).expect(201);
    const a = await createStaff(t, [{ code: "CASHIER" }]);
    const b = await createStaff(t, [{ code: "CASHIER" }]);
    const sa = await openShift(a.accessToken);
    const sb = await openShift(b.accessToken);
    const body = (sessionId: string) => ({ sessionId, items: [{ variantId: p.variantId, quantity: 1 }], payments: [{ method: "CASH", amount: "40.00" }] });
    const [r1, r2] = await Promise.all([
      t.http.post("/api/v1/pos/sales").set(bearer(a.accessToken)).set("Idempotency-Key", randomUUID()).send(body(sa)),
      t.http.post("/api/v1/pos/sales").set(bearer(b.accessToken)).set("Idempotency-Key", randomUUID()).send(body(sb)),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 422]);
    expect(await onHand(p.itemId)).toBe(0);
  });

  it("sets stock aside for online orders and gives it back when the order is cancelled", async () => {
    const p = await trackedProduct("60.00");
    await adjust(p.itemId, { direction: "IN", quantity: "4", reason: "Bake" }).expect(201);
    const c = await signUpCustomer(t);
    const tooMany = await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send({ variantId: p.variantId, quantity: 5 }).expect(422);
    expect(tooMany.body.error.message).toMatch(/Only 4 ×/);
    await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send({ variantId: p.variantId, quantity: 3 }).expect(201);
    const placed = await t.http.post("/api/v1/orders").set(bearer(c.accessToken)).set("Idempotency-Key", randomUUID()).send({ checkout: { fulfillmentType: "PICKUP" }, paymentMethod: "COD" }).expect(201);
    expect(await onHand(p.itemId)).toBe(1);
    await t.http.post(`/api/v1/orders/${placed.body.data.order.id}/cancel`).set(bearer(c.accessToken)).send({ reason: "Changed my mind" }).expect(200);
    expect(await onHand(p.itemId)).toBe(4);
  });
});

describe("purchasing", () => {
  it("orders from a supplier, receives in two deliveries with a rejection, and tracks cost", async () => {
    const butter = await rawItem({ reorderLevel: "0" });
    const sup = await t.http.post("/api/v1/purchases/suppliers").set(bearer(keeper.accessToken)).send({ name: `Amul Distributor ${uniq()}`, phone: "9822012345", paymentTermsDays: 15 }).expect(201);
    const supplierId = sup.body.data.id;
    const po = await t.http.post("/api/v1/purchases/orders").set(bearer(keeper.accessToken)).send({ supplierId, items: [{ inventoryItemId: butter.id, quantity: "10", unitPrice: "480", taxRate: 12 }] }).expect(201);
    expect(po.body.data).toMatchObject({ status: "DRAFT", subtotal: "4800.00", taxTotal: "576.00", total: "5376.00" });
    expect(po.body.data.poNumber).toMatch(/^PO\/MAIN\//);
    const poId = po.body.data.id;

    const early = await t.http.post("/api/v1/purchases/receipts").set(bearer(keeper.accessToken)).send({ supplierId, purchaseOrderId: poId, items: [{ inventoryItemId: butter.id, quantity: "1", unitCost: "480" }] }).expect(409);
    expect(early.body.error.message).toMatch(/Send the purchase order/);
    await t.http.post(`/api/v1/purchases/orders/${poId}/send`).set(bearer(keeper.accessToken)).expect(200);

    const g1 = await t.http.post("/api/v1/purchases/receipts").set(bearer(keeper.accessToken)).send({ supplierId, purchaseOrderId: poId, items: [{ inventoryItemId: butter.id, quantity: "7", rejectedQuantity: "1", unitCost: "480", batchNumber: "AM-221", expiresAt: isoDay(30) }] }).expect(201);
    expect(g1.body.data).toMatchObject({ value: "2880.00" });
    expect(g1.body.data.grnNumber).toMatch(/^GRN\//);
    expect(await onHand(butter.id)).toBe(6);
    expect((await t.http.get(`/api/v1/purchases/orders/${poId}`).set(bearer(keeper.accessToken))).body.data.status).toBe("PARTIALLY_RECEIVED");

    const over = await t.http.post("/api/v1/purchases/receipts").set(bearer(keeper.accessToken)).send({ supplierId, purchaseOrderId: poId, items: [{ inventoryItemId: butter.id, quantity: "5", unitCost: "480" }] }).expect(400);
    expect(JSON.stringify(over.body)).toMatch(/Only 4 still to receive/);
    await t.http.post("/api/v1/purchases/receipts").set(bearer(keeper.accessToken)).send({ supplierId, purchaseOrderId: poId, items: [{ inventoryItemId: butter.id, quantity: "4", unitCost: "500" }] }).expect(201);
    const done = await t.http.get(`/api/v1/purchases/orders/${poId}`).set(bearer(keeper.accessToken)).expect(200);
    expect(done.body.data).toMatchObject({ status: "RECEIVED" });
    expect(done.body.data.receipts).toHaveLength(2);
    await t.http.post(`/api/v1/purchases/orders/${poId}/cancel`).set(bearer(keeper.accessToken)).expect(409);

    const item = await t.prisma.inventoryItem.findUniqueOrThrow({ where: { id: butter.id } });
    expect(Number(item.lastPurchasePrice)).toBe(500);
    expect(Number(item.averageCost)).toBeCloseTo((6 * 480 + 4 * 500) / 10, 3);
    const batch = await t.prisma.stockBatch.findFirstOrThrow({ where: { inventoryItemId: butter.id, batchNumber: "AM-221" } });
    expect(Number(batch.quantityRemaining)).toBe(6);
  });

  it("records supplier bills, pays the oldest first and shows what is still owed", async () => {
    const sup = (await t.http.post("/api/v1/purchases/suppliers").set(bearer(keeper.accessToken)).send({ name: `Flour Mill ${uniq()}`, openingBalance: "1000.00", paymentTermsDays: 7 }).expect(201)).body.data;
    const bill = (n: string, date: string, taxable: string) => t.http.post("/api/v1/purchases/invoices").set(bearer(keeper.accessToken)).send({ supplierId: sup.id, invoiceNumber: n, invoiceDate: date, taxableAmount: taxable, taxAmount: "0" });
    const b1 = (await bill("FM-1", isoDay(-20), "3000.00").expect(201)).body.data;
    expect(b1).toMatchObject({ dueDate: isoDay(-13), overdue: true, status: "UNPAID" });
    await bill("FM-1", isoDay(-20), "3000.00").expect(409);
    const b2 = (await bill("FM-2", isoDay(-5), "2000.00").expect(201)).body.data;

    await t.http.post("/api/v1/purchases/payments").set(bearer(cashier.accessToken)).send({ supplierId: sup.id, amount: "100.00", method: "CASH", paidAt: isoDay(0) }).expect(403);
    const pay = await t.http.post("/api/v1/purchases/payments").set(bearer(keeper.accessToken)).send({ supplierId: sup.id, amount: "3500.00", method: "NET_BANKING", reference: "UTR123", paidAt: isoDay(0) }).expect(201);
    expect(pay.body.data.allocations).toEqual([
      { invoiceId: b1.id, invoiceNumber: "FM-1", amount: "3000.00" },
      { invoiceId: b2.id, invoiceNumber: "FM-2", amount: "500.00" },
    ]);
    const tooMuch = await t.http.post("/api/v1/purchases/payments").set(bearer(keeper.accessToken)).send({ supplierId: sup.id, amount: "2000.00", method: "UPI", paidAt: isoDay(0), allocations: [{ invoiceId: b2.id, amount: "1600.00" }] }).expect(400);
    expect(JSON.stringify(tooMuch.body)).toMatch(/Only ₹1500.00 is due/);

    const s = await t.http.get(`/api/v1/purchases/suppliers/${sup.id}`).set(bearer(keeper.accessToken)).expect(200);
    // 1000 opening + 5000 billed − 3500 paid
    expect(s.body.data.outstanding).toBe("2500.00");
    expect(s.body.data.invoices.map((i: { invoiceNumber: string; status: string }) => [i.invoiceNumber, i.status])).toEqual([
      ["FM-2", "PARTIALLY_PAID"],
      ["FM-1", "PAID"],
    ]);
  });
});

describe("transfers between branches", () => {
  it("sends stock out, receives it at the other branch with its expiry, and returns it if cancelled", async () => {
    const other = await t.prisma.branch.create({ data: { code: `B${uniq()}`.slice(0, 10).toUpperCase(), name: "Kothrud", addressLine1: "1 Paud Road", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "411038" } });
    const paneer = await rawItem({ unit: "KILOGRAM" });
    await adjust(paneer.id, { direction: "IN", quantity: "6", unitCost: "300", batch: { batchNumber: "P1", expiresAt: isoDay(3) } }).expect(201);

    const tr = await t.http.post("/api/v1/inventory/transfers").set(bearer(keeper.accessToken)).send({ toBranchId: other.id, items: [{ inventoryItemId: paneer.id, quantity: "4" }] }).expect(201);
    expect(tr.body.data.transferNumber).toMatch(/^TRF\//);
    await t.http.post(`/api/v1/inventory/transfers/${tr.body.data.id}/dispatch`).set(bearer(keeper.accessToken)).expect(200);
    expect(await onHand(paneer.id)).toBe(2);
    const bad = await t.http.post(`/api/v1/inventory/transfers/${tr.body.data.id}/receive`).set(bearer(keeper.accessToken)).set("X-Branch-Id", other.id).send({ items: [{ inventoryItemId: paneer.id, receivedQuantity: "5" }] }).expect(400);
    expect(JSON.stringify(bad.body)).toMatch(/More than the 4 sent/);
    const rec = await t.http.post(`/api/v1/inventory/transfers/${tr.body.data.id}/receive`).set(bearer(keeper.accessToken)).set("X-Branch-Id", other.id).send({ items: [{ inventoryItemId: paneer.id, receivedQuantity: "3.5" }] }).expect(200);
    expect(rec.body.data).toMatchObject({ status: "RECEIVED" });
    expect(await onHand(paneer.id, other.id)).toBe(3.5);
    const arrived = await t.prisma.stockBatch.findFirstOrThrow({ where: { branchId: other.id, inventoryItemId: paneer.id } });
    const sent = await t.prisma.stockBatch.findFirstOrThrow({ where: { branchId, inventoryItemId: paneer.id, batchNumber: "P1" } });
    expect(arrived.expiresAt?.getTime()).toBe(sent.expiresAt?.getTime());

    const tr2 = await t.http.post("/api/v1/inventory/transfers").set(bearer(keeper.accessToken)).send({ toBranchId: other.id, items: [{ inventoryItemId: paneer.id, quantity: "1" }] }).expect(201);
    await t.http.post(`/api/v1/inventory/transfers/${tr2.body.data.id}/dispatch`).set(bearer(keeper.accessToken)).expect(200);
    expect(await onHand(paneer.id)).toBe(1);
    await t.http.post(`/api/v1/inventory/transfers/${tr2.body.data.id}/cancel`).set(bearer(keeper.accessToken)).expect(200);
    expect(await onHand(paneer.id)).toBe(2);
    expect(Number(sent.quantityRemaining)).toBe(2); // read before cancel
    const back = await t.prisma.stockBatch.findUniqueOrThrow({ where: { id: sent.id } });
    expect(Number(back.quantityRemaining)).toBe(2);
  });
});
