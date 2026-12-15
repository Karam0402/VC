import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { io, type Socket } from "socket.io-client";
import { bearer, createStaff, createTestApp, loginOwner, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
let branchId: string;
let gst5: string;
let keeper: { userId: string; accessToken: string };
let manager: { userId: string; accessToken: string };
let baker: { userId: string; accessToken: string };
let cook: { userId: string; accessToken: string };
let cashier: { userId: string; accessToken: string };
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);

async function rawItem(name: string, unit = "KILOGRAM") {
  const r = await t.http
    .post("/api/v1/inventory/items")
    .set(bearer(keeper.accessToken))
    .send({ kind: "RAW_MATERIAL", name: `${name} ${uniq()}`, sku: `RM-${uniq()}`.toUpperCase(), unit, reorderLevel: "0" })
    .expect(201);
  return r.body.data as { id: string; name: string };
}

function stockIn(itemId: string, quantity: string, unitCost: string, expiresInDays?: number) {
  return t.http
    .post("/api/v1/inventory/adjustments")
    .set(bearer(keeper.accessToken))
    .send({ inventoryItemId: itemId, direction: "IN", quantity, unitCost, reason: "Opening stock", ...(expiresInDays ? { batch: { expiresAt: isoDay(expiresInDays) } } : {}) })
    .expect(201);
}

async function product(opts: { name: string; price: string; trackStock?: boolean; catalogType?: "BAKERY" | "FOOD"; kitchenStation?: string }) {
  const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `${opts.name} ${uniq()}`, catalogType: opts.catalogType ?? "BAKERY" }).expect(201);
  const r = await t.http
    .post("/api/v1/admin/products")
    .set(bearer(owner))
    .send({
      categoryId: cat.body.data.id,
      taxRateId: gst5,
      name: `${opts.name} ${uniq()}`,
      prepTimeMinutes: 0,
      ...(opts.kitchenStation ? { kitchenStation: opts.kitchenStation } : {}),
      variants: [{ name: "Piece", sku: `PR-${uniq()}`.toUpperCase(), mrp: opts.price, sellingPrice: opts.price, trackStock: opts.trackStock ?? false }],
    })
    .expect(201);
  const variantId = r.body.data.variants[0].id as string;
  const item = await t.prisma.inventoryItem.findUnique({ where: { productVariantId: variantId } });
  return { productId: r.body.data.id as string, variantId, itemId: item?.id ?? null };
}

async function onHand(itemId: string) {
  const l = await t.prisma.stockLevel.findUnique({ where: { branchId_inventoryItemId: { branchId, inventoryItemId: itemId } } });
  return l ? Number(l.quantityOnHand) : 0;
}

const shifts = new Map<string, string>();
async function openShift(token: string) {
  if (shifts.has(token)) return shifts.get(token)!;
  const code = `K${uniq()}`.slice(0, 16).toUpperCase();
  const term = await t.prisma.posTerminal.create({ data: { branchId, code, name: `Till ${code}` } });
  const id = (await t.http.post("/api/v1/pos/sessions").set(bearer(token)).send({ terminalId: term.id, openingCash: "500.00" }).expect(201)).body.data.id as string;
  shifts.set(token, id);
  return id;
}

async function placeOnline(variantId: string, quantity = 1) {
  const c = await signUpCustomer(t);
  await t.http.post("/api/v1/cart/items").set(bearer(c.accessToken)).send({ variantId, quantity }).expect(201);
  const placed = await t.http.post("/api/v1/orders").set(bearer(c.accessToken)).set("Idempotency-Key", randomUUID()).send({ checkout: { fulfillmentType: "PICKUP" }, paymentMethod: "COD" }).expect(201);
  return { customer: c, orderId: placed.body.data.order.id as string };
}

async function setStatus(orderId: string, status: string) {
  const d = await t.http.get(`/api/v1/admin/orders/${orderId}`).set(bearer(owner)).expect(200);
  return t.http.patch(`/api/v1/admin/orders/${orderId}/status`).set(bearer(owner)).send({ status, version: d.body.data.version }).expect(200);
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  branchId = (await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })).id;
  gst5 = (await t.prisma.taxRate.findFirstOrThrow({ where: { name: "GST 5%" } })).id;
  keeper = await createStaff(t, [{ code: "INVENTORY_MANAGER" }]);
  manager = await createStaff(t, [{ code: "STORE_MANAGER" }]);
  baker = await createStaff(t, [{ code: "BAKERY_STAFF" }]);
  cook = await createStaff(t, [{ code: "KITCHEN_STAFF" }]);
  cashier = await createStaff(t, [{ code: "CASHIER" }]);
  await t.http.patch("/api/v1/admin/store").set(bearer(owner)).send({ latitude: 18.5204, longitude: 73.8567, acceptsOnlineOrders: true, deliveryEnabled: true, pickupEnabled: true, deliveryRadiusKm: 10, minOrderValue: "0.00", pickupLeadMinutes: 0 }).expect(200);
  await t.http.put("/api/v1/admin/store/hours").set(bearer(owner)).send({ days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: "00:00", closesAt: "23:59" })) }).expect(200);
  const settings = await t.prisma.businessSettings.findFirstOrThrow();
  await t.prisma.businessSettings.update({ where: { id: settings.id }, data: { paymentConfig: JSON.stringify({ cod: true, online: true }), pricesIncludeTax: true } });
});
afterAll(() => t.close());

describe("recipes", () => {
  it("costs a recipe from ingredient prices and keeps every version", async () => {
    const flour = await rawItem("Maida");
    const butter = await rawItem("Butter");
    await stockIn(flour.id, "10", "50");
    await stockIn(butter.id, "5", "400");
    const p = await product({ name: "Croissant", price: "40.00", trackStock: true });

    // Bakery staff can't write recipes.
    await t.http.post("/api/v1/production/recipes").set(bearer(baker.accessToken)).send({ productId: p.productId, name: "x", yieldQuantity: "1", ingredients: [{ inventoryItemId: flour.id, quantity: "1" }] }).expect(403);
    await t.http.post("/api/v1/production/recipes").set(bearer(keeper.accessToken)).send({ productId: p.productId, name: "Bad", yieldQuantity: "1", ingredients: [{ inventoryItemId: p.itemId, quantity: "1" }] }).expect(400);

    const v1 = await t.http
      .post("/api/v1/production/recipes")
      .set(bearer(keeper.accessToken))
      .send({ productId: p.productId, name: "Butter croissant", yieldQuantity: "10", ingredients: [{ inventoryItemId: flour.id, quantity: "1", wastagePercent: 10 }, { inventoryItemId: butter.id, quantity: "0.5" }] })
      .expect(201);
    // (1 kg × 1.1 × ₹50) + (0.5 kg × ₹400) = ₹255 for 10 pieces.
    expect(v1.body.data).toMatchObject({ version: 1, isActive: true, cost: { batch: "255.00", perUnit: "25.50", complete: true } });

    const v2 = await t.http
      .post("/api/v1/production/recipes")
      .set(bearer(keeper.accessToken))
      .send({ productId: p.productId, name: "Butter croissant", yieldQuantity: "10", ingredients: [{ inventoryItemId: flour.id, quantity: "1" }, { inventoryItemId: butter.id, quantity: "0.4" }] })
      .expect(201);
    expect(v2.body.data).toMatchObject({ version: 2, cost: { perUnit: "21.00" } });
    const d = await t.http.get(`/api/v1/production/recipes/${v2.body.data.id}`).set(bearer(baker.accessToken)).expect(200);
    expect(d.body.data.history.map((h: { version: number }) => h.version)).toEqual(expect.arrayContaining([1, 2]));
    const old = await t.http.get(`/api/v1/production/recipes/${v1.body.data.id}`).set(bearer(baker.accessToken)).expect(200);
    expect(old.body.data.isActive).toBe(false);
  });
});

describe("production", () => {
  it("bakes a batch: uses the oldest ingredients first, stocks the good pieces at real cost and books rejects", async () => {
    const flour = await rawItem("Atta");
    const butter = await rawItem("White butter");
    await stockIn(flour.id, "1", "50", 2); // older batch, used first
    await stockIn(flour.id, "5", "60", 10);
    await stockIn(butter.id, "2", "400", 20);
    const p = await product({ name: "Bun", price: "40.00", trackStock: true });
    await t.http
      .post("/api/v1/production/recipes")
      .set(bearer(keeper.accessToken))
      .send({ productId: p.productId, name: "Bun", yieldQuantity: "10", ingredients: [{ inventoryItemId: flour.id, quantity: "1", wastagePercent: 10 }, { inventoryItemId: butter.id, quantity: "0.5" }] })
      .expect(201);

    await t.http.post("/api/v1/production/orders").set(bearer(baker.accessToken)).send({ scheduledDate: isoDay(0), items: [{ variantId: p.variantId, plannedQuantity: "20" }] }).expect(403);
    await t.http.post("/api/v1/production/orders").set(bearer(manager.accessToken)).send({ scheduledDate: isoDay(-2), items: [{ variantId: p.variantId, plannedQuantity: "20" }] }).expect(400);
    const o = await t.http.post("/api/v1/production/orders").set(bearer(manager.accessToken)).send({ scheduledDate: isoDay(0), items: [{ variantId: p.variantId, plannedQuantity: "20" }] }).expect(201);
    expect(o.body.data.productionNumber).toMatch(/^PRD\//);
    expect(o.body.data.status).toBe("PLANNED");
    const need = Object.fromEntries(o.body.data.requirements.map((r: { inventoryItemId: string; needed: string; short: string | null }) => [r.inventoryItemId, r]));
    expect(need[flour.id]).toMatchObject({ needed: "2.2", available: "6", short: null });
    expect(need[butter.id]).toMatchObject({ needed: "1", short: null });

    const id = o.body.data.id as string;
    await t.http.post(`/api/v1/production/orders/${id}/start`).set(bearer(baker.accessToken)).expect(200);
    await t.http.post(`/api/v1/production/orders/${id}/start`).set(bearer(baker.accessToken)).expect(409);
    const itemId = o.body.data.items[0].id as string;
    const done = await t.http.post(`/api/v1/production/orders/${id}/complete`).set(bearer(baker.accessToken)).send({ items: [{ itemId, producedQuantity: "18", rejectedQuantity: "2" }] }).expect(200);
    expect(done.body.data).toMatchObject({ status: "COMPLETED" });
    expect(done.body.data.items[0]).toMatchObject({ producedQuantity: "18", rejectedQuantity: "2" });

    // 2.2 kg flour: all of the older 1 kg batch, then 1.2 kg of the newer one.
    const batches = await t.prisma.stockBatch.findMany({ where: { inventoryItemId: flour.id }, orderBy: { expiresAt: "asc" } });
    expect(batches.map((b) => Number(b.quantityRemaining))).toEqual([0, 3.8]);
    expect(await onHand(butter.id)).toBe(1);
    expect(await onHand(p.itemId!)).toBe(18);
    // Cost: 1 × 50 + 1.2 × 60 + 1 × 400 = ₹522 for 20 pieces made.
    const out = await t.prisma.stockBatch.findFirstOrThrow({ where: { inventoryItemId: p.itemId! } });
    expect(Number(out.unitCost)).toBeCloseTo(26.1, 2);
    expect(Number(done.body.data.items[0].unitCost)).toBeCloseTo(26.1, 2);
    const waste = await t.prisma.productionWastage.findMany({ where: { productionOrderItemId: itemId } });
    expect(waste).toHaveLength(1);
    expect(waste[0]).toMatchObject({ reason: "QUALITY_REJECTED" });
    expect(Number(waste[0]!.quantity)).toBe(2);

    await t.http.post(`/api/v1/production/orders/${id}/complete`).set(bearer(baker.accessToken)).send({ items: [{ itemId, producedQuantity: "1" }] }).expect(409);
    const qc = await t.http.post(`/api/v1/production/orders/${id}/quality-check`).set(bearer(manager.accessToken)).send({ passed: true }).expect(200);
    expect(qc.body.data.status).toBe("READY_FOR_SALE");
    expect(await onHand(p.itemId!)).toBe(18);
  });

  it("refuses to finish a batch the stores can't cover, and shows the shortfall", async () => {
    const sugar = await rawItem("Sugar");
    await stockIn(sugar.id, "1", "45");
    const p = await product({ name: "Laddoo", price: "20.00", trackStock: true });
    await t.http.post("/api/v1/production/recipes").set(bearer(keeper.accessToken)).send({ productId: p.productId, name: "Laddoo", yieldQuantity: "10", ingredients: [{ inventoryItemId: sugar.id, quantity: "1" }] }).expect(201);
    const o = await t.http.post("/api/v1/production/orders").set(bearer(manager.accessToken)).send({ scheduledDate: isoDay(1), items: [{ variantId: p.variantId, plannedQuantity: "30" }] }).expect(201);
    expect(o.body.data.requirements[0]).toMatchObject({ needed: "3", available: "1", short: "2" });
    const r = await t.http.post(`/api/v1/production/orders/${o.body.data.id}/complete`).set(bearer(baker.accessToken)).send({ items: [{ itemId: o.body.data.items[0].id, producedQuantity: "30" }] });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("INSUFFICIENT_STOCK");
    expect(await onHand(sugar.id)).toBe(1);
    const again = await t.http.get(`/api/v1/production/orders/${o.body.data.id}`).set(bearer(baker.accessToken)).expect(200);
    expect(again.body.data.status).toBe("PLANNED");
    await t.http.post(`/api/v1/production/orders/${o.body.data.id}/cancel`).set(bearer(manager.accessToken)).expect(200);
  });

  it("quarantines and writes off a batch that fails the quality check", async () => {
    const cream = await rawItem("Cream");
    await stockIn(cream.id, "2", "300", 5);
    const p = await product({ name: "Eclair", price: "60.00", trackStock: true });
    await t.http.post("/api/v1/production/recipes").set(bearer(keeper.accessToken)).send({ productId: p.productId, name: "Eclair", yieldQuantity: "10", ingredients: [{ inventoryItemId: cream.id, quantity: "1" }] }).expect(201);
    const o = await t.http.post("/api/v1/production/orders").set(bearer(manager.accessToken)).send({ scheduledDate: isoDay(0), items: [{ variantId: p.variantId, plannedQuantity: "10" }] }).expect(201);
    await t.http.post(`/api/v1/production/orders/${o.body.data.id}/quality-check`).set(bearer(manager.accessToken)).send({ passed: false }).expect(409);
    await t.http.post(`/api/v1/production/orders/${o.body.data.id}/complete`).set(bearer(baker.accessToken)).send({ items: [{ itemId: o.body.data.items[0].id, producedQuantity: "10" }] }).expect(200);
    expect(await onHand(p.itemId!)).toBe(10);
    const qc = await t.http.post(`/api/v1/production/orders/${o.body.data.id}/quality-check`).set(bearer(manager.accessToken)).send({ passed: false, notes: "Cream split" }).expect(200);
    expect(qc.body.data.status).toBe("QUALITY_CHECKED");
    expect(qc.body.data.items[0].batches[0].qualityPassed).toBe(false);
    expect(await onHand(p.itemId!)).toBe(0);
    const batch = await t.prisma.stockBatch.findFirstOrThrow({ where: { inventoryItemId: p.itemId! } });
    expect(batch.isQuarantined).toBe(true);
    const waste = await t.prisma.productionWastage.findMany({ where: { inventoryItemId: p.itemId! } });
    expect(Number(waste[0]!.costAmount)).toBeCloseTo(300, 2);
  });

  it("plans the day from customers' cake orders and shelf items running low", async () => {
    const cake = await product({ name: "Truffle cake", price: "550.00" });
    const shelf = await product({ name: "Rusk", price: "30.00", trackStock: true });
    await t.prisma.inventoryItem.update({ where: { id: shelf.itemId! }, data: { reorderLevel: 10 } });
    const { orderId } = await placeOnline(cake.variantId);
    const plan = await t.http.get("/api/v1/production/plan").query({ date: isoDay(0) }).set(bearer(baker.accessToken)).expect(200);
    const line = plan.body.data.customerOrders.find((l: { order: { id: string } }) => l.order.id === orderId);
    expect(line).toMatchObject({ variantId: cake.variantId, quantity: 1 });
    expect(plan.body.data.restock.find((r: { variantId: string }) => r.variantId === shelf.variantId)).toMatchObject({ available: "0", suggested: "20", low: true });

    // Once it's on a production order, it drops off the plan.
    await t.http.post("/api/v1/production/orders").set(bearer(manager.accessToken)).send({ scheduledDate: isoDay(0), items: [{ variantId: cake.variantId, plannedQuantity: "1", orderItemId: line.orderItemId }] }).expect(201);
    const after = await t.http.get("/api/v1/production/plan").query({ date: isoDay(0) }).set(bearer(baker.accessToken)).expect(200);
    expect(after.body.data.customerOrders.find((l: { order: { id: string } }) => l.order.id === orderId)).toBeUndefined();
    await setStatus(orderId, "CANCELLED");
  });
});

describe("kitchen display", () => {
  type Ticket = { id: string; ticketNumber: string; status: string; source: { type: string; id: string }; items: Array<{ id: string; name: string; done: boolean }> };
  const tickets = async (token = cook.accessToken, view = "active") => (await t.http.get("/api/v1/kds/tickets").query({ station: "FOOD_KITCHEN", view }).set(bearer(token)).expect(200)).body.data as Ticket[];

  it("sends counter bills to the kitchen, skips ready shelf items, and bumps through to served", async () => {
    const dosa = await product({ name: "Masala dosa", price: "90.00", catalogType: "FOOD" });
    const shelf = await product({ name: "Packed chips", price: "20.00", trackStock: true, catalogType: "FOOD" });
    await stockIn(shelf.itemId!, "5", "10");
    const session = await openShift(cashier.accessToken);
    const sale = await t.http
      .post("/api/v1/pos/sales")
      .set(bearer(cashier.accessToken))
      .set("Idempotency-Key", randomUUID())
      .send({ sessionId: session, items: [{ variantId: dosa.variantId, quantity: 2 }, { variantId: shelf.variantId, quantity: 1 }], payments: [{ method: "CASH", amount: "200.00" }] })
      .expect(201);
    const mine = (await tickets()).find((x) => x.source.id === sale.body.data.id)!;
    expect(mine).toMatchObject({ status: "QUEUED", source: { type: "COUNTER" } });
    expect(mine.ticketNumber).toMatch(/^C\d+/);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]!.name).toContain("Masala dosa");

    await t.http.get("/api/v1/kds/tickets").set(bearer(cashier.accessToken)).expect(403);
    await t.http.post(`/api/v1/kds/tickets/${mine.id}/served`).set(bearer(cook.accessToken)).expect(409);
    await t.http.post(`/api/v1/kds/items/${mine.items[0]!.id}/toggle`).set(bearer(cook.accessToken)).expect(200);
    await t.http.post(`/api/v1/kds/tickets/${mine.id}/start`).set(bearer(cook.accessToken)).expect(200);
    await t.http.post(`/api/v1/kds/tickets/${mine.id}/ready`).set(bearer(cook.accessToken)).expect(200);
    await t.http.post(`/api/v1/kds/tickets/${mine.id}/recall`).set(bearer(cook.accessToken)).expect(200);
    await t.http.post(`/api/v1/kds/tickets/${mine.id}/ready`).set(bearer(cook.accessToken)).expect(200);
    const served = await t.http.post(`/api/v1/kds/tickets/${mine.id}/served`).set(bearer(cook.accessToken)).expect(200);
    expect(served.body.data.status).toBe("SERVED");
    expect((await tickets()).some((x) => x.id === mine.id)).toBe(false);
    expect((await tickets(cook.accessToken, "done")).some((x) => x.id === mine.id)).toBe(true);
  });

  it("gets an online order's ticket once the store confirms it, and moves the order as the kitchen works", async () => {
    const thali = await product({ name: "Veg thali", price: "180.00", catalogType: "FOOD" });
    const { orderId } = await placeOnline(thali.variantId, 2);
    expect((await tickets()).some((x) => x.source.id === orderId)).toBe(false);
    await setStatus(orderId, "CONFIRMED");
    const mine = (await tickets()).find((x) => x.source.id === orderId)!;
    expect(mine).toMatchObject({ status: "QUEUED", source: { type: "ONLINE" } });
    expect(mine.ticketNumber).toMatch(/^W\d+/);

    await t.http.post(`/api/v1/kds/tickets/${mine.id}/start`).set(bearer(cook.accessToken)).expect(200);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("PREPARING");
    // Moving the order again doesn't print a second ticket.
    expect(await t.prisma.kitchenTicket.count({ where: { orderId } })).toBe(1);
    await t.http.post(`/api/v1/kds/tickets/${mine.id}/ready`).set(bearer(cook.accessToken)).expect(200);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("READY_FOR_PICKUP");
    await setStatus(orderId, "DELIVERED");
  });

  it("pulls the ticket when the order is cancelled", async () => {
    const thali = await product({ name: "Paneer roll", price: "120.00", catalogType: "FOOD" });
    const { orderId } = await placeOnline(thali.variantId);
    await setStatus(orderId, "CONFIRMED");
    await setStatus(orderId, "CANCELLED");
    const ticket = await t.prisma.kitchenTicket.findFirstOrThrow({ where: { orderId } });
    expect(ticket.status).toBe("CANCELLED");
    expect((await tickets()).some((x) => x.source.id === orderId)).toBe(false);
  });

  it("pushes live updates only to signed-in kitchen staff", async () => {
    await t.app.listen(0);
    const port = (t.app.getHttpServer().address() as AddressInfo).port;
    const connect = (token: string) => io(`http://127.0.0.1:${port}/kds`, { path: "/api/v1/realtime", auth: { token }, transports: ["websocket"], reconnection: false });
    const wait = <T>(s: Socket, ev: string) => new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no ${ev}`)), 5000);
      s.once(ev, (x: T) => {
        clearTimeout(timer);
        resolve(x);
      });
    });

    const customer = await signUpCustomer(t);
    const outsider = connect(customer.accessToken);
    expect(await wait<{ message: string }>(outsider, "denied")).toMatchObject({ message: expect.stringContaining("kitchen") });
    outsider.close();

    const screen = connect(cook.accessToken);
    expect(await wait<{ branchId: string }>(screen, "ready")).toEqual({ branchId });
    const changed = wait<{ reason: string }>(screen, "tickets.changed");
    const tea = await product({ name: "Masala chai", price: "30.00", catalogType: "FOOD" });
    const session = await openShift(cashier.accessToken);
    await t.http.post("/api/v1/pos/sales").set(bearer(cashier.accessToken)).set("Idempotency-Key", randomUUID()).send({ sessionId: session, items: [{ variantId: tea.variantId, quantity: 1 }], payments: [{ method: "CASH", amount: "30.00" }] }).expect(201);
    expect(await changed).toMatchObject({ reason: "pos.sale" });
    screen.close();
  });
});
