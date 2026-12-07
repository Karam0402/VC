import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  bearer,
  createStaff,
  createTestApp,
  loginOwner,
  signUpCustomer,
  type TestApp,
} from "./app";

let t: TestApp;
let owner: string;
let branchId: string;
let cashier: { userId: string; email: string; accessToken: string };
let manager: { userId: string; email: string; accessToken: string };
const uniq = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const product: Record<string, { variantId: string; productId: string }> = {};

async function terminal() {
  const code = `T${uniq()}`.slice(0, 16).toUpperCase();
  return (
    await t.prisma.posTerminal.create({
      data: { branchId, code, name: `Till ${code}` },
    })
  ).id;
}

async function openShift(token: string, openingCash = "1000.00") {
  const r = await t.http
    .post("/api/v1/pos/sessions")
    .set(bearer(token))
    .send({ terminalId: await terminal(), openingCash })
    .expect(201);
  return r.body.data.id as string;
}

function sell(
  token: string,
  body: Record<string, unknown>,
  key = randomUUID(),
) {
  return t.http
    .post("/api/v1/pos/sales")
    .set(bearer(token))
    .set("Idempotency-Key", key)
    .send(body);
}

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  branchId = (
    await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })
  ).id;
  cashier = await createStaff(t, [{ code: "CASHIER" }]);
  manager = await createStaff(t, [{ code: "STORE_MANAGER" }]);
  await t.http
    .patch("/api/v1/admin/settings")
    .set(bearer(owner))
    .send({
      pricesIncludeTax: true,
      loyaltyPointsPerRupee: "0.1",
      loyaltyPointValue: "0.5",
    })
    .expect(200);

  const cat = await t.http
    .post("/api/v1/admin/categories")
    .set(bearer(owner))
    .send({ name: `POS ${uniq()}`, catalogType: "BAKERY" })
    .expect(201);
  const rates = (
    await t.http.get("/api/v1/admin/tax-rates").set(bearer(owner)).expect(200)
  ).body.data as Array<{ id: string; rate: string }>;
  const gst5 = rates.find((r) => Number(r.rate) === 5)!.id;
  const make = async (
    key: string,
    price: string,
    extra: Record<string, unknown> = {},
  ) => {
    const r = await t.http
      .post("/api/v1/admin/products")
      .set(bearer(owner))
      .send({
        categoryId: cat.body.data.id,
        taxRateId: gst5,
        name: `${key} ${uniq()}`,
        variants: [
          {
            name: "Piece",
            sku: `P-${uniq()}`.toUpperCase(),
            barcode: `89${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 90 + 10)}`,
            mrp: price,
            sellingPrice: price,
          },
        ],
        ...extra,
      })
      .expect(201);
    product[key] = {
      variantId: r.body.data.variants[0].id,
      productId: r.body.data.id,
    };
  };
  await make("puff", "25.00");
  await make("cake", "420.00");
  await make("onlineOnly", "100.00", { availableInPos: false });
});
afterAll(() => t.close());

describe("shifts", () => {
  it("opens one shift per till and per cashier, and needs POS access", async () => {
    const term = await terminal();
    const kitchen = await createStaff(t, [{ code: "KITCHEN_STAFF" }]);
    await t.http
      .post("/api/v1/pos/sessions")
      .set(bearer(kitchen.accessToken))
      .send({ terminalId: term, openingCash: "0" })
      .expect(403);

    const a = await createStaff(t, [{ code: "CASHIER" }]);
    const b = await createStaff(t, [{ code: "CASHIER" }]);
    await t.http
      .post("/api/v1/pos/sessions")
      .set(bearer(a.accessToken))
      .send({ terminalId: term, openingCash: "500.00" })
      .expect(201);
    const busy = await t.http
      .post("/api/v1/pos/sessions")
      .set(bearer(b.accessToken))
      .send({ terminalId: term, openingCash: "500.00" })
      .expect(409);
    expect(busy.body.error.code).toBe("SESSION_OPEN");
    const twice = await t.http
      .post("/api/v1/pos/sessions")
      .set(bearer(a.accessToken))
      .send({ terminalId: await terminal(), openingCash: "0" })
      .expect(409);
    expect(twice.body.error.message).toMatch(/already have a shift open/);

    const boot = await t.http
      .get("/api/v1/pos/bootstrap")
      .set(bearer(a.accessToken))
      .expect(200);
    expect(boot.body.data.session.terminalId).toBe(term);
    expect(boot.body.data.can).toMatchObject({
      discount: false,
      cancel: false,
      refund: false,
      closeShift: true,
    });
  });

  it("lets the owner add and rename tills, but not switch off one with an open shift", async () => {
    const code = `C${uniq()}`.slice(0, 10).toUpperCase();
    const add = await t.http
      .post(`/api/v1/admin/branches/${branchId}/terminals`)
      .set(bearer(owner))
      .send({ name: "Front counter", code, paperWidthMm: 58 })
      .expect(201);
    const till = add.body.data.find((x: { code: string }) => x.code === code);
    expect(till).toMatchObject({
      name: "Front counter",
      paperWidthMm: 58,
      isActive: true,
      shiftOpen: false,
    });
    await t.http
      .post(`/api/v1/admin/branches/${branchId}/terminals`)
      .set(bearer(owner))
      .send({ name: "Copy", code })
      .expect(409);
    await t.http
      .post(`/api/v1/admin/branches/${branchId}/terminals`)
      .set(bearer(cashier.accessToken))
      .send({ name: "Mine", code: "X1" })
      .expect(403);

    const c = await createStaff(t, [{ code: "CASHIER" }]);
    await t.http
      .post("/api/v1/pos/sessions")
      .set(bearer(c.accessToken))
      .send({ terminalId: till.id, openingCash: "0" })
      .expect(201);
    const off = await t.http
      .patch(`/api/v1/admin/branches/${branchId}/terminals/${till.id}`)
      .set(bearer(owner))
      .send({ isActive: false })
      .expect(409);
    expect(off.body.error.code).toBe("SHIFT_OPEN");
    const renamed = await t.http
      .patch(`/api/v1/admin/branches/${branchId}/terminals/${till.id}`)
      .set(bearer(owner))
      .send({ name: "Counter A", paperWidthMm: 80 })
      .expect(200);
    expect(
      renamed.body.data.find((x: { id: string }) => x.id === till.id),
    ).toMatchObject({ name: "Counter A", paperWidthMm: 80, shiftOpen: true });
  });

  it("serves the counter menu without online-only items", async () => {
    const r = await t.http
      .get("/api/v1/pos/catalog")
      .set(bearer(cashier.accessToken))
      .expect(200);
    const ids = r.body.data.products.map((p: { id: string }) => p.id);
    expect(ids).toContain(product.puff!.productId);
    expect(ids).not.toContain(product.onlineOnly!.productId);
    const puff = r.body.data.products.find(
      (p: { id: string }) => p.id === product.puff!.productId,
    );
    expect(puff.variants[0].barcode).toMatch(/^89/);
    expect(puff.taxRate).toBe(5);
  });
});

describe("billing", () => {
  it("bills cash with change, numbers it, prints it and counts it in the drawer", async () => {
    const sessionId = await openShift(cashier.accessToken);
    const q = await t.http
      .post("/api/v1/pos/quote")
      .set(bearer(cashier.accessToken))
      .send({
        items: [
          { variantId: product.puff!.variantId, quantity: 4 },
          { variantId: product.cake!.variantId, quantity: 1 },
        ],
      })
      .expect(200);
    // 4 × 25 + 420 = 520, GST included at 5%: taxable 495.24, CGST 12.38, SGST 12.38
    expect(q.body.data.totals).toMatchObject({
      subtotal: "520.00",
      total: "520.00",
      cgst: "12.38",
      sgst: "12.38",
      igst: "0.00",
    });

    const r = await sell(cashier.accessToken, {
      sessionId,
      items: [
        { variantId: product.puff!.variantId, quantity: 4 },
        { variantId: product.cake!.variantId, quantity: 1 },
      ],
      payments: [{ method: "CASH", amount: "600.00" }],
    }).expect(201);
    const sale = r.body.data;
    expect(sale.status).toBe("COMPLETED");
    expect(sale.billNumber).toMatch(/^BILL\/MAIN\/\d{4}-\d{2}\/\d{6}$/);
    expect(sale.totals).toMatchObject({
      total: "520.00",
      tendered: "600.00",
      change: "80.00",
    });

    const invoice = await t.prisma.invoice.findFirst({
      where: { posSaleId: sale.id },
    });
    expect(invoice).toMatchObject({
      type: "POS_SALE",
      invoiceNumber: sale.billNumber,
    });

    const rec = await t.http
      .get(`/api/v1/pos/sales/${sale.id}/receipt`)
      .query({ width: "58" })
      .set(bearer(cashier.accessToken))
      .expect(200);
    expect(rec.body.data.width).toBe(58);
    const text: string = rec.body.data.text;
    expect(text).toContain(sale.billNumber);
    expect(text).toMatch(/CGST 2\.5% on 495\.24\s+12\.38/);
    expect(text).toMatch(/Change\s+80\.00/);
    for (const line of text.split("\n"))
      expect(line.length).toBeLessThanOrEqual(32);

    const bin = await t.http
      .get(`/api/v1/pos/sales/${sale.id}/receipt`)
      .query({ format: "escpos" })
      .set(bearer(cashier.accessToken))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const bytes = bin.body as Buffer;
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...bytes.subarray(2, 5)]).toEqual([0x1b, 0x70, 0x00]); // cash: open the drawer
    expect([...bytes.subarray(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);

    const rep = await t.http
      .get(`/api/v1/pos/sessions/${sessionId}/report`)
      .set(bearer(cashier.accessToken))
      .expect(200);
    expect(rep.body.data).toMatchObject({
      bills: 1,
      netSales: "520.00",
      cash: { opening: "1000.00", sales: "520.00", expected: "1520.00" },
    });
    expect(rep.body.data.byMethod).toEqual([
      { method: "CASH", amount: "520.00", count: 1 },
    ]);
  });

  it("splits a bill across UPI and cash, and refuses short or over-paid cards", async () => {
    const sessionId = await openShift(cashier.accessToken).catch(
      async () =>
        (
          await t.prisma.posSession.findFirstOrThrow({
            where: { status: "OPEN", openedBy: { userId: cashier.userId } },
          })
        ).id,
    );
    const items = [{ variantId: product.cake!.variantId, quantity: 1 }];
    const short = await sell(cashier.accessToken, {
      sessionId,
      items,
      payments: [{ method: "CASH", amount: "400.00" }],
    }).expect(422);
    expect(short.body.error.message).toBe("₹20.00 still to pay");
    const over = await sell(cashier.accessToken, {
      sessionId,
      items,
      payments: [{ method: "CARD", amount: "500.00" }],
    }).expect(422);
    expect(over.body.error.code).toBe("PAYMENT_OVER");

    const r = await sell(cashier.accessToken, {
      sessionId,
      items,
      payments: [
        { method: "UPI", amount: "300.00", reference: "UPI123456" },
        { method: "CASH", amount: "200.00" },
      ],
    }).expect(201);
    expect(r.body.data.totals.change).toBe("80.00");
    expect(r.body.data.payments).toEqual([
      { method: "UPI", amount: "300.00", reference: "UPI123456" },
      { method: "CASH", amount: "200.00", reference: null },
    ]);
    const moves = await t.prisma.cashMovement.findMany({
      where: { posSaleId: r.body.data.id },
    });
    expect(moves.map((m) => [m.type, m.amount.toFixed(2)])).toEqual([
      ["CASH_SALE", "120.00"],
    ]);
  });

  it("never bills twice for the same key, even at the same moment", async () => {
    const sessionId = (
      await t.prisma.posSession.findFirstOrThrow({
        where: { status: "OPEN", openedBy: { userId: cashier.userId } },
      })
    ).id;
    const key = randomUUID();
    const body = {
      sessionId,
      items: [{ variantId: product.puff!.variantId, quantity: 1 }],
      payments: [{ method: "CASH", amount: "25.00" }],
    };
    const [a, b] = await Promise.all([
      sell(cashier.accessToken, body, key),
      sell(cashier.accessToken, body, key),
    ]);
    const ok = [a, b].filter((x) => x.status === 201);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const again = await sell(cashier.accessToken, body, key).expect(201);
    for (const x of ok) expect(x.body.data.id).toBe(again.body.data.id);
    expect(
      await t.prisma.posSale.count({
        where: { idempotencyKey: `${cashier.userId}:${key}` },
      }),
    ).toBe(1);
  });

  it("refuses items not sold at the counter", async () => {
    const sessionId = (
      await t.prisma.posSession.findFirstOrThrow({
        where: { status: "OPEN", openedBy: { userId: cashier.userId } },
      })
    ).id;
    const r = await sell(cashier.accessToken, {
      sessionId,
      items: [{ variantId: product.onlineOnly!.variantId, quantity: 1 }],
      payments: [{ method: "CASH", amount: "100.00" }],
    }).expect(422);
    expect(r.body.error.message).toMatch(/not sold at the counter/);
  });

  it("holds a bill, recalls and changes it, then completes it; held bills block closing", async () => {
    const sessionId = (
      await t.prisma.posSession.findFirstOrThrow({
        where: { status: "OPEN", openedBy: { userId: cashier.userId } },
      })
    ).id;
    const held = await sell(cashier.accessToken, {
      sessionId,
      items: [{ variantId: product.puff!.variantId, quantity: 2 }],
      hold: { label: "Table 4" },
    }).expect(201);
    expect(held.body.data).toMatchObject({
      status: "HELD",
      billNumber: null,
      holdLabel: "Table 4",
    });
    const list = await t.http
      .get("/api/v1/pos/sales")
      .query({ status: "HELD", sessionId })
      .set(bearer(cashier.accessToken))
      .expect(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toContain(
      held.body.data.id,
    );

    const blocked = await t.http
      .post(`/api/v1/pos/sessions/${sessionId}/close`)
      .set(bearer(cashier.accessToken))
      .send({ countedCash: "0" })
      .expect(409);
    expect(blocked.body.error.code).toBe("HELD_BILLS");

    const done = await sell(cashier.accessToken, {
      sessionId,
      resumeHeldId: held.body.data.id,
      items: [{ variantId: product.puff!.variantId, quantity: 3 }],
      payments: [{ method: "CASH", amount: "75.00" }],
    }).expect(201);
    expect(done.body.data).toMatchObject({
      id: held.body.data.id,
      status: "COMPLETED",
      holdLabel: null,
      totals: { total: "75.00" },
    });
    expect(done.body.data.billNumber).toMatch(/^BILL\//);
    const again = await sell(cashier.accessToken, {
      sessionId,
      resumeHeldId: held.body.data.id,
      items: [{ variantId: product.puff!.variantId, quantity: 1 }],
      payments: [{ method: "CASH", amount: "25.00" }],
    }).expect(409);
    expect(again.body.error.code).toBe("NOT_HELD");

    const other = await sell(cashier.accessToken, {
      sessionId,
      items: [{ variantId: product.puff!.variantId, quantity: 1 }],
      hold: { label: "Mr Rao" },
    }).expect(201);
    await t.http
      .delete(`/api/v1/pos/sales/${other.body.data.id}`)
      .set(bearer(cashier.accessToken))
      .expect(204);
    const after = await t.http
      .get("/api/v1/pos/sales")
      .query({ status: "HELD", sessionId })
      .set(bearer(cashier.accessToken))
      .expect(200);
    expect(after.body.data).toHaveLength(0);
  });
});

describe("discounts, coupons and loyalty", () => {
  it("lets only staff with the discount permission give a manual discount", async () => {
    const items = [{ variantId: product.cake!.variantId, quantity: 1 }];
    const no = await t.http
      .post("/api/v1/pos/quote")
      .set(bearer(cashier.accessToken))
      .send({
        items,
        manualDiscount: { type: "AMOUNT", value: "20", reason: "Regular" },
      })
      .expect(403);
    expect(no.body.error.code).toBe("APPROVAL_REQUIRED");
    const yes = await t.http
      .post("/api/v1/pos/quote")
      .set(bearer(manager.accessToken))
      .send({
        items,
        manualDiscount: {
          type: "PERCENT",
          value: "10",
          reason: "Staff family",
        },
      })
      .expect(200);
    expect(yes.body.data.totals).toMatchObject({
      manualDiscount: "42.00",
      total: "378.00",
    });
  });

  it("accepts counter coupons only", async () => {
    const now = Date.now();
    const mk = (code: string, validInPos: boolean, validOnline: boolean) =>
      t.http
        .post("/api/v1/admin/coupons")
        .set(bearer(owner))
        .send({
          code,
          title: code,
          discountType: "FIXED",
          discountValue: "50.00",
          minOrderValue: "100.00",
          validInPos,
          validOnline,
          startsAt: new Date(now - 60_000).toISOString(),
          expiresAt: new Date(now + 86_400_000).toISOString(),
          usageLimitPerUser: null,
        })
        .expect(201);
    const shop = `SHOP${uniq()}`.toUpperCase().slice(0, 20);
    const web = `WEB${uniq()}`.toUpperCase().slice(0, 20);
    await mk(shop, true, false);
    await mk(web, false, true);
    const items = [{ variantId: product.cake!.variantId, quantity: 1 }];
    const bad = await t.http
      .post("/api/v1/pos/quote")
      .set(bearer(cashier.accessToken))
      .send({ items, couponCode: web })
      .expect(422);
    expect(bad.body.error.message).toBe(
      "This coupon can't be used at the counter",
    );
    const good = await t.http
      .post("/api/v1/pos/quote")
      .set(bearer(cashier.accessToken))
      .send({ items, couponCode: shop })
      .expect(200);
    expect(good.body.data.totals).toMatchObject({
      couponDiscount: "50.00",
      total: "370.00",
    });
  });

  it("finds or adds a walk-in customer, who earns and spends points", async () => {
    const c = await signUpCustomer(t);
    const found = await t.http
      .get("/api/v1/pos/customers")
      .query({ q: c.phone.slice(-6) })
      .set(bearer(cashier.accessToken))
      .expect(200);
    expect(found.body.data[0].id).toBe(c.user.id);

    const phone = `98${String(Date.now()).slice(-8)}`;
    const added = await t.http
      .post("/api/v1/pos/customers")
      .set(bearer(cashier.accessToken))
      .send({ phone, fullName: "Walk In" })
      .expect(201);
    expect(added.body.meta.existing).toBe(false);
    const again = await t.http
      .post("/api/v1/pos/customers")
      .set(bearer(cashier.accessToken))
      .send({ phone, fullName: "Walk In" })
      .expect(201);
    expect(again.body.data.id).toBe(added.body.data.id);

    const sessionId = (
      await t.prisma.posSession.findFirstOrThrow({
        where: { status: "OPEN", openedBy: { userId: cashier.userId } },
      })
    ).id;
    const first = await sell(cashier.accessToken, {
      sessionId,
      customerId: c.user.id,
      items: [{ variantId: product.cake!.variantId, quantity: 1 }],
      payments: [{ method: "CARD", amount: "420.00", reference: "4242" }],
    }).expect(201);
    expect(first.body.data.loyaltyPointsEarned).toBe(42);
    expect(
      (await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } }))
        .loyaltyBalance,
    ).toBe(42);

    const noCustomer = await t.http
      .post("/api/v1/pos/quote")
      .set(bearer(cashier.accessToken))
      .send({
        items: [{ variantId: product.puff!.variantId, quantity: 4 }],
        loyaltyPoints: 10,
      })
      .expect(422);
    expect(noCustomer.body.error.code).toBe("CUSTOMER_REQUIRED");
    const spend = await sell(cashier.accessToken, {
      sessionId,
      customerId: c.user.id,
      loyaltyPoints: 40,
      items: [{ variantId: product.puff!.variantId, quantity: 4 }],
      payments: [{ method: "CASH", amount: "80.00" }],
    }).expect(201);
    expect(spend.body.data.totals).toMatchObject({
      discount: "20.00",
      total: "80.00",
    });
    // 42 - 40 used + 8 earned on ₹80
    expect(
      (await t.prisma.user.findUniqueOrThrow({ where: { id: c.user.id } }))
        .loyaltyBalance,
    ).toBe(10);
  });
});

describe("cancel and returns", () => {
  it("cancels a bill only with a manager's approval, and undoes the money", async () => {
    const sessionId = (
      await t.prisma.posSession.findFirstOrThrow({
        where: { status: "OPEN", openedBy: { userId: cashier.userId } },
      })
    ).id;
    const s = await sell(cashier.accessToken, {
      sessionId,
      items: [{ variantId: product.cake!.variantId, quantity: 1 }],
      payments: [{ method: "CASH", amount: "420.00" }],
    }).expect(201);

    const ask = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/cancel`)
      .set(bearer(cashier.accessToken))
      .send({ reason: "Customer changed mind" })
      .expect(403);
    expect(ask.body.error.code).toBe("APPROVAL_REQUIRED");

    await t.http
      .put("/api/v1/pos/my-pin")
      .set(bearer(manager.accessToken))
      .send({ pin: "1111", currentPassword: "StaffPass1" })
      .expect(422);
    await t.http
      .put("/api/v1/pos/my-pin")
      .set(bearer(manager.accessToken))
      .send({ pin: "4826", currentPassword: "wrong" })
      .expect(422);
    await t.http
      .put("/api/v1/pos/my-pin")
      .set(bearer(manager.accessToken))
      .send({ pin: "4826", currentPassword: "StaffPass1" })
      .expect(204);

    const wrong = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/cancel`)
      .set(bearer(cashier.accessToken))
      .send({ reason: "Customer changed mind", approverPin: "9999" })
      .expect(403);
    expect(wrong.body.error.code).toBe("WRONG_PIN");
    const ok = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/cancel`)
      .set(bearer(cashier.accessToken))
      .send({ reason: "Customer changed mind", approverPin: "4826" })
      .expect(200);
    expect(ok.body.data).toMatchObject({
      status: "CANCELLED",
      cancelReason: "Customer changed mind",
    });
    const row = await t.prisma.posSale.findUniqueOrThrow({
      where: { id: s.body.data.id },
    });
    expect(row.cancelAuthorizedById).toBe(manager.userId);
    const moves = await t.prisma.cashMovement.findMany({
      where: { posSaleId: s.body.data.id },
      orderBy: { createdAt: "asc" },
    });
    expect(moves.map((m) => [m.type, m.amount.toFixed(2)])).toEqual([
      ["CASH_SALE", "420.00"],
      ["CASH_REFUND", "-420.00"],
    ]);
    await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/cancel`)
      .set(bearer(cashier.accessToken))
      .send({ reason: "Again", approverPin: "4826" })
      .expect(409);
  });

  it("locks PIN approvals after five wrong tries", async () => {
    const c2 = await createStaff(t, [{ code: "CASHIER" }]);
    const sid = await openShift(c2.accessToken, "100.00");
    const s = await sell(c2.accessToken, {
      sessionId: sid,
      items: [{ variantId: product.puff!.variantId, quantity: 1 }],
      payments: [{ method: "CASH", amount: "25.00" }],
    }).expect(201);
    for (let i = 0; i < 5; i++)
      await t.http
        .post(`/api/v1/pos/sales/${s.body.data.id}/cancel`)
        .set(bearer(c2.accessToken))
        .send({ reason: "Test", approverPin: "0000" })
        .expect(403);
    await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/cancel`)
      .set(bearer(c2.accessToken))
      .send({ reason: "Test", approverPin: "4826" })
      .expect(429);
  });

  it("returns some items for a credit note, then the rest; never more than was sold", async () => {
    const sid = await openShift(manager.accessToken, "500.00");
    const s = await sell(manager.accessToken, {
      sessionId: sid,
      items: [
        { variantId: product.puff!.variantId, quantity: 4 },
        { variantId: product.cake!.variantId, quantity: 1 },
      ],
      payments: [{ method: "UPI", amount: "520.00", reference: "UPI99" }],
    }).expect(201);
    const puffLine = s.body.data.items.find(
      (i: { quantity: number }) => i.quantity === 4,
    ).id;
    const cakeLine = s.body.data.items.find(
      (i: { quantity: number }) => i.quantity === 1,
    ).id;

    const r1 = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/refunds`)
      .set(bearer(manager.accessToken))
      .send({
        items: [{ itemId: puffLine, quantity: 2 }],
        method: "CASH",
        reason: "Stale puffs",
      })
      .expect(201);
    expect(r1.body.data.refund).toMatchObject({
      amount: "50.00",
      method: "CASH",
    });
    expect(r1.body.data.refund.creditNoteNumber).toMatch(/^CN\/MAIN\//);
    expect(r1.body.data.sale).toMatchObject({
      status: "COMPLETED",
      totals: { refunded: "50.00" },
    });

    const tooMany = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/refunds`)
      .set(bearer(manager.accessToken))
      .send({
        items: [{ itemId: puffLine, quantity: 3 }],
        method: "CASH",
        reason: "More",
      })
      .expect(422);
    expect(tooMany.body.error.message).toMatch(
      /Only 2 × .* can still be returned/,
    );
    const cardNo = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/refunds`)
      .set(bearer(manager.accessToken))
      .send({
        items: [{ itemId: cakeLine, quantity: 1 }],
        method: "CARD",
        reason: "Wrong cake",
      })
      .expect(422);
    expect(cardNo.body.error.code).toBe("REFUND_METHOD");

    const r2 = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/refunds`)
      .set(bearer(manager.accessToken))
      .send({
        items: [
          { itemId: puffLine, quantity: 2 },
          { itemId: cakeLine, quantity: 1 },
        ],
        method: "UPI",
        reason: "Wrong order",
      })
      .expect(201);
    expect(r2.body.data.refund.amount).toBe("470.00");
    expect(r2.body.data.sale).toMatchObject({
      status: "REFUNDED",
      totals: { refunded: "520.00" },
    });
    expect(
      await t.prisma.invoice.count({
        where: { posSaleId: s.body.data.id, type: "CREDIT_NOTE" },
      }),
    ).toBe(2);

    const cashier2 = await t.http
      .post(`/api/v1/pos/sales/${s.body.data.id}/refunds`)
      .set(bearer(cashier.accessToken))
      .send({
        items: [{ itemId: puffLine, quantity: 1 }],
        method: "CASH",
        reason: "x" + "yz",
      })
      .expect(409);
    expect(cashier2.body.error.code).toBe("NOT_REFUNDABLE");
  });
});

describe("cash drawer and day close", () => {
  it("records pay-ins and pay-outs and works out the cash variance at close", async () => {
    const sid = await openShift(manager.accessToken).catch(
      async () =>
        (
          await t.prisma.posSession.findFirstOrThrow({
            where: { status: "OPEN", openedBy: { userId: manager.userId } },
          })
        ).id,
    );
    const cashierOnly = await t.http
      .post(`/api/v1/pos/sessions/${sid}/cash`)
      .set(bearer(cashier.accessToken))
      .send({ type: "PAY_IN", amount: "100.00", reason: "Change from bank" })
      .expect(403);
    expect(cashierOnly.status).toBe(403);
    await t.http
      .post(`/api/v1/pos/sessions/${sid}/cash`)
      .set(bearer(manager.accessToken))
      .send({ type: "PAY_IN", amount: "200.00", reason: "Change from bank" })
      .expect(201);
    await t.http
      .post(`/api/v1/pos/sessions/${sid}/cash`)
      .set(bearer(manager.accessToken))
      .send({ type: "PAY_OUT", amount: "150.00", reason: "Milk delivery" })
      .expect(201);
    const tooMuch = await t.http
      .post(`/api/v1/pos/sessions/${sid}/cash`)
      .set(bearer(manager.accessToken))
      .send({ type: "PAY_OUT", amount: "99999.00", reason: "Oops" })
      .expect(422);
    expect(tooMuch.body.error.code).toBe("NOT_ENOUGH_CASH");

    // 500 float − 50 cash return (previous test) + 200 in − 150 out = 500
    const before = await t.http
      .get(`/api/v1/pos/sessions/${sid}/report`)
      .set(bearer(manager.accessToken))
      .expect(200);
    expect(before.body.data.cash).toMatchObject({
      opening: "500.00",
      refunds: "50.00",
      payIns: "200.00",
      payOuts: "150.00",
      expected: "500.00",
    });

    const closed = await t.http
      .post(`/api/v1/pos/sessions/${sid}/close`)
      .set(bearer(manager.accessToken))
      .send({ countedCash: "490.00", notes: "₹10 short" })
      .expect(200);
    expect(closed.body.data).toMatchObject({
      status: "CLOSED",
      cash: { expected: "500.00", counted: "490.00", variance: "-10.00" },
    });
    await t.http
      .post(`/api/v1/pos/sessions/${sid}/close`)
      .set(bearer(manager.accessToken))
      .send({ countedCash: "490.00" })
      .expect(409);
    const late = await sell(manager.accessToken, {
      sessionId: sid,
      items: [{ variantId: product.puff!.variantId, quantity: 1 }],
      payments: [{ method: "CASH", amount: "25.00" }],
    }).expect(409);
    expect(late.body.error.code).toBe("SESSION_CLOSED");
  });

  it("summarises the day for the branch", async () => {
    const cashierDay = await t.http
      .get("/api/v1/pos/reports/day")
      .set(bearer(cashier.accessToken))
      .expect(403);
    expect(cashierDay.status).toBe(403);
    const r = await t.http
      .get("/api/v1/pos/reports/day")
      .set(bearer(manager.accessToken))
      .expect(200);
    const d = r.body.data;
    expect(d.bills).toBeGreaterThanOrEqual(6);
    expect(d.cancelled.count).toBeGreaterThanOrEqual(1);
    expect(Number(d.refunds.amount)).toBeGreaterThanOrEqual(520);
    expect(
      d.shifts.some(
        (s: { variance: string | null }) => s.variance === "-10.00",
      ),
    ).toBe(true);
    const methodSum = d.byMethod.reduce(
      (s: number, m: { amount: string }) => s + Number(m.amount),
      0,
    );
    // What was taken in, by method, equals the bills' total; net sales is that minus refunds.
    expect((methodSum - Number(d.refunds.amount)).toFixed(2)).toBe(d.netSales);
  });
});

describe("overview dashboard", () => {
  it("counts counter bills next to online orders", async () => {
    const d = (
      await t.http.get("/api/v1/admin/dashboard").set(bearer(owner)).expect(200)
    ).body.data;
    const pos = d.byChannel.find((c: { key: string }) => c.key === "POS");
    expect(pos.orders).toBeGreaterThanOrEqual(6);
    expect(d.byFulfillment.map((f: { key: string }) => f.key)).toContain(
      "COUNTER",
    );
    expect(d.byPaymentMethod.map((f: { key: string }) => f.key)).toContain(
      "STORE",
    );
    expect(d.notes[0]).toMatch(/counter/);
  });
});
