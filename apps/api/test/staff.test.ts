import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { bearer, createStaff, createTestApp, loginOwner, randomEmail, signUpCustomer, type TestApp } from "./app";

let t: TestApp;
let owner: string;
let mainId: string;
let gst5: string;
const uniq = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const hhmm = (offsetMin: number) => new Date(Date.now() + (330 + offsetMin) * 60_000).toISOString().slice(11, 16);
const roleId = async (code: string) => (await t.prisma.role.findUniqueOrThrow({ where: { code } })).id;

beforeAll(async () => {
  t = await createTestApp();
  owner = await loginOwner(t);
  mainId = (await t.prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })).id;
  gst5 = (await t.prisma.taxRate.findFirstOrThrow({ where: { name: "GST 5%" } })).id;
});
afterAll(() => t.close());

describe("staff accounts", () => {
  it("creates a staff member who can sign in, hides pay from those who can't manage staff, and deactivates them", async () => {
    const email = randomEmail();
    const r = await t.http
      .post("/api/v1/staff")
      .set(bearer(owner))
      .send({ fullName: "Asha Patil", email, password: "Welcome123", branchId: mainId, designation: "Cashier", monthlySalary: "18000.00", roles: [{ roleId: await roleId("CASHIER") }] })
      .expect(201);
    expect(r.body.data).toMatchObject({ fullName: "Asha Patil", designation: "Cashier", monthlySalary: "18000.00", active: true, roles: [{ code: "CASHIER" }] });
    expect(r.body.data.employeeCode).toMatch(/^EMP\d{6}$/);
    const staffId = r.body.data.id as string;

    await t.http.post("/api/v1/staff").set(bearer(owner)).send({ fullName: "Again", email, password: "Welcome123", branchId: mainId, designation: "Cashier", roles: [{ roleId: await roleId("CASHIER") }] }).expect(409);
    await t.http.post("/api/v1/staff").set(bearer(owner)).send({ fullName: "No login", password: "Welcome123", branchId: mainId, designation: "Cashier", roles: [{ roleId: await roleId("CASHIER") }] }).expect(400);

    const login = await t.http.post("/api/v1/auth/login").set("X-Client-Platform", "ANDROID").send({ email, password: "Welcome123" }).expect(200);
    const token = login.body.data.accessToken as string;

    // A cashier can't see the staff list; a manager sees it without pay.
    await t.http.get("/api/v1/staff").set(bearer(token)).expect(403);
    const manager = await createStaff(t, [{ code: "STORE_MANAGER" }]);
    const seen = await t.http.get(`/api/v1/staff/${staffId}`).set(bearer(manager.accessToken)).expect(200);
    expect(seen.body.data.monthlySalary).toBeNull();

    // Only an owner hands out the owner role.
    const admin = await createStaff(t, [{ code: "ADMIN" }]);
    await t.http.post("/api/v1/staff").set(bearer(admin.accessToken)).send({ fullName: "Co Owner", email: randomEmail(), password: "Welcome123", branchId: mainId, designation: "Partner", roles: [{ roleId: await roleId("OWNER") }] }).expect(403);

    // An edit changes only what it sends.
    const edited = await t.http.patch(`/api/v1/staff/${staffId}`).set(bearer(owner)).send({ designation: "Senior cashier" }).expect(200);
    expect(edited.body.data).toMatchObject({ designation: "Senior cashier", monthlySalary: "18000.00", fullName: "Asha Patil" });

    await t.http.post(`/api/v1/staff/${staffId}/deactivate`).set(bearer(owner)).expect(200);
    await t.http.get("/api/v1/auth/me").set(bearer(token)).expect(401);
    await t.http.post("/api/v1/auth/login").set("X-Client-Platform", "ANDROID").send({ email, password: "Welcome123" }).expect(403);
    const list = await t.http.get("/api/v1/staff").query({ status: "inactive" }).set(bearer(owner)).expect(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toContain(staffId);

    await t.http.post(`/api/v1/staff/${staffId}/reactivate`).set(bearer(owner)).expect(200);
    await t.http.post(`/api/v1/staff/${staffId}/password`).set(bearer(owner)).send({ password: "NewPass1234" }).expect(204);
    await t.http.post("/api/v1/auth/login").set("X-Client-Platform", "ANDROID").send({ email, password: "NewPass1234" }).expect(200);
  });

  it("won't let you deactivate yourself", async () => {
    const admin = await createStaff(t, [{ code: "ADMIN" }]);
    const me = await t.prisma.staffProfile.findUniqueOrThrow({ where: { userId: admin.userId } });
    const r = await t.http.post(`/api/v1/staff/${me.id}/deactivate`).set(bearer(admin.accessToken)).expect(409);
    expect(r.body.error.code).toBe("SELF");
  });
});

describe("roster, attendance and tasks", () => {
  it("rosters a shift, checks in and out, and shows the day to the manager", async () => {
    const baker = await createStaff(t, [{ code: "BAKERY_STAFF" }]);
    const manager = await createStaff(t, [{ code: "STORE_MANAGER" }]);
    const bakerProfile = await t.prisma.staffProfile.findUniqueOrThrow({ where: { userId: baker.userId } });
    const d = today();

    // A shift that started 30 minutes ago and runs to the end of the day.
    const start = hhmm(-30);
    const end = start < "23:00" ? "23:59" : hhmm(60);
    const shift = await t.http.post("/api/v1/staff/shifts").set(bearer(manager.accessToken)).send({ staffIds: [bakerProfile.id], dates: [d], name: "Morning bake", startTime: start, endTime: end }).expect(201);
    expect(shift.body.data).toHaveLength(1);
    const clash = await t.http.post("/api/v1/staff/shifts").set(bearer(manager.accessToken)).send({ staffIds: [bakerProfile.id], dates: [d], startTime: start, endTime: end }).expect(409);
    expect(clash.body.error.code).toBe("SHIFT_CLASH");

    // Staff can't roster.
    await t.http.post("/api/v1/staff/shifts").set(bearer(baker.accessToken)).send({ staffIds: [bakerProfile.id], dates: [d], startTime: "06:00", endTime: "07:00" }).expect(403);

    const before = await t.http.get("/api/v1/staff/me/dashboard").set(bearer(baker.accessToken)).expect(200);
    expect(before.body.data).toMatchObject({ today: d, canCheckIn: true, canCheckOut: false, attendance: null });
    expect(before.body.data.shifts[0]).toMatchObject({ date: d, name: "Morning bake", startTime: start });

    const inn = await t.http.post("/api/v1/staff/attendance/check-in").set(bearer(baker.accessToken)).expect(200);
    expect(inn.body.data).toMatchObject({ canCheckIn: false, canCheckOut: true, attendance: { status: "PRESENT" } });
    await t.http.post("/api/v1/staff/attendance/check-in").set(bearer(baker.accessToken)).expect(409);
    const out = await t.http.post("/api/v1/staff/attendance/check-out").set(bearer(baker.accessToken)).expect(200);
    // Under four hours is a half day.
    expect(out.body.data.attendance).toMatchObject({ status: "HALF_DAY", workedMinutes: 0 });
    await t.http.post("/api/v1/staff/attendance/check-out").set(bearer(baker.accessToken)).expect(409);

    // Checked in 30 minutes after the shift began: late.
    const grid = await t.http.get("/api/v1/staff/attendance").query({ from: d, to: d, staffId: bakerProfile.id }).set(bearer(manager.accessToken)).expect(200);
    expect(grid.body.data[0].days[0]).toMatchObject({ date: d, status: "HALF_DAY", late: true, shift: { start } });
    expect(grid.body.data[0].summary).toMatchObject({ present: 0.5, late: 1 });

    // The manager corrects it: a full day, 09:00 to 17:30.
    const y = addDays(d, -1);
    const fixed = await t.http.put("/api/v1/staff/attendance").set(bearer(manager.accessToken)).send({ staffId: bakerProfile.id, date: y, status: "PRESENT", checkIn: "09:00", checkOut: "17:30" }).expect(200);
    expect(fixed.body.data[0].days[0]).toMatchObject({ date: y, status: "PRESENT", checkIn: "09:00", checkOut: "17:30", workedMinutes: 510, marked: true });
    await t.http.put("/api/v1/staff/attendance").set(bearer(manager.accessToken)).send({ staffId: bakerProfile.id, date: addDays(d, 2), status: "LEAVE" }).expect(400);
  });

  it("assigns a task: the assignee is told and ticks it off", async () => {
    const cook = await createStaff(t, [{ code: "KITCHEN_STAFF" }]);
    const manager = await createStaff(t, [{ code: "STORE_MANAGER" }]);
    const cookProfile = await t.prisma.staffProfile.findUniqueOrThrow({ where: { userId: cook.userId } });
    const task = await t.http.post("/api/v1/staff/tasks").set(bearer(manager.accessToken)).send({ title: "Deep clean the oven", assigneeId: cookProfile.id, priority: "HIGH" }).expect(201);
    expect(task.body.data).toMatchObject({ title: "Deep clean the oven", status: "TODO", priority: "HIGH", assignee: { id: cookProfile.id } });

    const inbox = await t.http.get("/api/v1/me/notifications").set(bearer(cook.accessToken)).expect(200);
    expect(inbox.body.meta.unread).toBeGreaterThanOrEqual(1);
    const note = inbox.body.data.find((n: { type: string }) => n.type === "TASK_ASSIGNED");
    expect(note).toMatchObject({ title: "New task for you", body: "Deep clean the oven" });
    await t.http.post(`/api/v1/me/notifications/${note.id}/read`).set(bearer(cook.accessToken)).expect(204);
    const after = await t.http.get("/api/v1/me/notifications").set(bearer(cook.accessToken)).expect(200);
    expect(after.body.data.find((n: { id: string }) => n.id === note.id).readAt).not.toBeNull();

    // Kitchen staff can't hand out tasks, but can finish their own.
    await t.http.post("/api/v1/staff/tasks").set(bearer(cook.accessToken)).send({ title: "Nope" }).expect(403);
    const done = await t.http.post(`/api/v1/staff/me/tasks/${task.body.data.id}/status`).set(bearer(cook.accessToken)).send({ status: "DONE" }).expect(200);
    expect(done.body.data.tasks.find((x: { id: string }) => x.id === task.body.data.id)).toMatchObject({ status: "DONE" });
    const open = await t.http.get("/api/v1/staff/tasks").query({ status: "OPEN", assigneeId: cookProfile.id }).set(bearer(manager.accessToken)).expect(200);
    expect(open.body.data).toHaveLength(0);
  });
});

describe("expenses", () => {
  it("records, corrects and removes running costs", async () => {
    const cats = await t.http.get("/api/v1/expense-categories").set(bearer(owner)).expect(200);
    const rent = cats.body.data.find((c: { name: string }) => c.name === "Rent");
    expect(rent).toBeTruthy();
    await t.http.post("/api/v1/expenses").set(bearer(owner)).send({ categoryId: rent.id, amount: "100.00", expenseDate: addDays(today(), 3), method: "UPI" }).expect(400);
    const e = await t.http.post("/api/v1/expenses").set(bearer(owner)).send({ categoryId: rent.id, amount: "25000.00", taxAmount: "4500.00", expenseDate: today(), method: "NET_BANKING", paidTo: "Landlord" }).expect(201);
    expect(e.body.data).toMatchObject({ amount: "25000.00", taxAmount: "4500.00", total: "29500.00", method: "NET_BANKING" });
    const p = await t.http.patch(`/api/v1/expenses/${e.body.data.id}`).set(bearer(owner)).send({ notes: "December" }).expect(200);
    expect(p.body.data).toMatchObject({ amount: "25000.00", taxAmount: "4500.00", notes: "December" });
    const cashier = await createStaff(t, [{ code: "CASHIER" }]);
    await t.http.get("/api/v1/expenses").set(bearer(cashier.accessToken)).expect(403);
    await t.http.delete(`/api/v1/expenses/${e.body.data.id}`).set(bearer(owner)).expect(204);
    const list = await t.http.get("/api/v1/expenses").query({ from: today(), to: today() }).set(bearer(owner)).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).not.toContain(e.body.data.id);
  });
});

describe("reports", () => {
  // Reports run in a fresh branch so other tests' sales don't change the numbers.
  let branchId: string;
  let boss: { userId: string; accessToken: string };
  let cashier: { userId: string; accessToken: string };
  let keeper: { userId: string; accessToken: string };
  let puffItemId: string;
  const d = today();

  beforeAll(async () => {
    const b = await t.prisma.branch.create({ data: { code: `R${uniq()}`.slice(0, 10).toUpperCase(), name: "Baner", addressLine1: "1 Baner Road", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "411045" } });
    branchId = b.id;
    boss = await createStaff(t, [{ code: "ADMIN", branchId }], branchId);
    cashier = await createStaff(t, [{ code: "CASHIER", branchId }], branchId);
    keeper = await createStaff(t, [{ code: "INVENTORY_MANAGER", branchId }], branchId);
    await t.http.patch("/api/v1/admin/settings").set(bearer(owner)).send({ pricesIncludeTax: true }).expect(200);

    // Puff: stock-tracked, bought in at ₹20 each. Coffee: made to order, cost price ₹30.
    const cat = await t.http.post("/api/v1/admin/categories").set(bearer(owner)).send({ name: `Report snacks ${uniq()}`, catalogType: "BAKERY" }).expect(201);
    const puff = await t.http.post("/api/v1/admin/products").set(bearer(owner)).send({ categoryId: cat.body.data.id, taxRateId: gst5, name: `Report puff ${uniq()}`, hsnCode: "1905", prepTimeMinutes: 0, variants: [{ name: "Piece", sku: `RP-${uniq()}`.toUpperCase(), mrp: "52.50", sellingPrice: "52.50", trackStock: true }] }).expect(201);
    const coffee = await t.http.post("/api/v1/admin/products").set(bearer(owner)).send({ categoryId: cat.body.data.id, taxRateId: gst5, name: `Report coffee ${uniq()}`, hsnCode: "2101", prepTimeMinutes: 0, variants: [{ name: "Cup", sku: `RC-${uniq()}`.toUpperCase(), mrp: "105.00", sellingPrice: "105.00", costPrice: "30.00" }] }).expect(201);
    const puffVariant = puff.body.data.variants[0].id as string;
    const coffeeVariant = coffee.body.data.variants[0].id as string;
    puffItemId = (await t.prisma.inventoryItem.findUniqueOrThrow({ where: { productVariantId: puffVariant } })).id;
    await t.http.post("/api/v1/inventory/adjustments").set(bearer(keeper.accessToken)).send({ inventoryItemId: puffItemId, direction: "IN", quantity: "10", unitCost: "20", reason: "Opening stock" }).expect(201);

    // One bill: 4 puffs + 1 coffee = ₹315 with 5% GST inside (₹300 + ₹15).
    const term = await t.prisma.posTerminal.create({ data: { branchId, code: `T${uniq()}`.slice(0, 16).toUpperCase(), name: "Report till" } });
    const session = await t.http.post("/api/v1/pos/sessions").set(bearer(cashier.accessToken)).send({ terminalId: term.id, openingCash: "0.00" }).expect(201);
    const sale = await t.http
      .post("/api/v1/pos/sales")
      .set(bearer(cashier.accessToken))
      .set("Idempotency-Key", randomUUID())
      .send({ sessionId: session.body.data.id, items: [{ variantId: puffVariant, quantity: 4 }, { variantId: coffeeVariant, quantity: 1 }], payments: [{ method: "UPI", amount: "315.00", reference: "UPI1" }] })
      .expect(201);
    expect(sale.body.data.totals.total).toBe("315.00");
    // Return one puff, refunded by UPI: credit note of ₹52.50 (₹50 + ₹2.50 GST).
    const puffLine = sale.body.data.items.find((i: { quantity: number }) => i.quantity === 4).id;
    await t.http.post(`/api/v1/pos/sales/${sale.body.data.id}/refunds`).set(bearer(boss.accessToken)).send({ items: [{ itemId: puffLine, quantity: 1 }], method: "UPI", reason: "Dropped", restock: false }).expect(201);

    // One puff wasted (₹20), and rent of ₹1,000 + ₹180 GST.
    await t.http.post("/api/v1/inventory/wastage").set(bearer(keeper.accessToken)).send({ inventoryItemId: puffItemId, quantity: "1", reason: "DAMAGED" }).expect(201);
    const rent = (await t.prisma.expenseCategory.findFirstOrThrow({ where: { name: "Rent" } })).id;
    await t.http.post("/api/v1/expenses").set(bearer(boss.accessToken)).send({ categoryId: rent, amount: "1000.00", taxAmount: "180.00", expenseDate: d, method: "UPI" }).expect(201);
  });

  const get = (key: string, token = boss.accessToken, extra: Record<string, string> = {}) => t.http.get(`/api/v1/reports/${key}`).query({ from: d, to: d, ...extra }).set(bearer(token));
  const summary = (r: { body: { data: { summary: Array<{ label: string; value: unknown }> } } }) => Object.fromEntries(r.body.data.summary.map((s) => [s.label, s.value]));

  it("lists the reports a person may open", async () => {
    const all = await t.http.get("/api/v1/reports").set(bearer(boss.accessToken)).expect(200);
    expect(all.body.data.map((r: { key: string }) => r.key)).toEqual(expect.arrayContaining(["sales", "tax", "profit-loss"]));
    expect(all.body.meta.canExport).toBe(true);
    const manager = await createStaff(t, [{ code: "STORE_MANAGER" }]);
    const some = await t.http.get("/api/v1/reports").set(bearer(manager.accessToken)).expect(200);
    expect(some.body.data.map((r: { key: string }) => r.key)).not.toContain("profit-loss");
    await get("profit-loss", manager.accessToken).expect(403);
    await get("nope").expect(404);
    await t.http.get("/api/v1/reports/sales").query({ from: d, to: addDays(d, 400) }).set(bearer(boss.accessToken)).expect(400);
    await get("sales", cashier.accessToken).expect(403);
  });

  it("adds up sales, refunds and GST", async () => {
    const r = await get("sales").expect(200);
    expect(r.body.data).toMatchObject({ key: "sales", from: d, to: d, branch: "Baner" });
    expect(summary(r)).toMatchObject({ "Gross sales": "315.00", Refunds: "52.50", "Net sales": "262.50", "Orders and bills": 1, "Average bill": "315.00", "GST collected": "15.00" });
    expect(r.body.data.sections[0].rows).toEqual([expect.objectContaining({ key: d, bills: 1, gross: "315.00", refunds: "52.50", net: "262.50" })]);

    const pay = await get("payments").expect(200);
    expect(summary(pay)).toMatchObject({ "Money in": "315.00", Refunded: "52.50", "Net received": "262.50", "Cash, net": "0.00" });
  });

  it("costs products: batch cost for stocked items, cost price for made-to-order", async () => {
    const r = await get("products").expect(200);
    const rows = r.body.data.sections[0].rows as Array<Record<string, unknown>>;
    expect(rows.find((x) => String(x.product).startsWith("Report puff"))).toMatchObject({ qty: 4, net: "200.00", tax: "10.00", gross: "210.00", cost: "80.00", margin: 60 });
    expect(rows.find((x) => String(x.product).startsWith("Report coffee"))).toMatchObject({ qty: 1, net: "100.00", cost: "30.00", margin: 70 });
    const cats = await get("categories").expect(200);
    expect(summary(cats)).toMatchObject({ "Sales before GST": "300.00", "Bakery share": 100 });
  });

  it("summarises GST by rate and HSN with credit notes", async () => {
    const r = await get("tax").expect(200);
    expect(summary(r)).toMatchObject({ "Output GST": "15.00", "Less credit notes": "2.50", "Net output GST": "12.50", "Input GST paid": "180.00" });
    expect(r.body.data.sections[0].rows).toEqual([expect.objectContaining({ rate: "5%", taxable: "300.00", cgst: "7.50", sgst: "7.50", igst: "0.00" })]);
    expect(r.body.data.sections[1].rows.map((x: { hsn: string }) => x.hsn).sort()).toEqual(["1905", "2101"]);
    expect(r.body.data.sections[2].rows[0]).toMatchObject({ taxable: "50.00", total: "52.50" });
  });

  it("works down to net profit", async () => {
    const r = await get("profit-loss").expect(200);
    // 300 sales − 50 returned = 250; cost 80 + 30 = 110 (the returned puff was not restocked, so its cost stays sold);
    // gross 140; wastage 20; rent 1000 → net −880.
    expect(summary(r)).toMatchObject({ "Net sales": "250.00", "Gross profit": "140.00", "Expenses and wastage": "1020.00", "Net profit": "-880.00" });
    const lines = Object.fromEntries(r.body.data.sections[0].rows.map((x: { key: string; amount: string }) => [x.key, x.amount]));
    expect(lines).toMatchObject({ sales: "300.00", refunds: "-50.00", cogs: "-110.00", wastage: "-20.00", "exp:Rent": "-1000.00", net: "-880.00" });

    const waste = await get("wastage").expect(200);
    expect(summary(waste)).toMatchObject({ "Wastage cost": "20.00", "Biggest reason": "Damaged" });
    const stock = await get("inventory").expect(200);
    // 10 in − 4 sold − 1 wasted = 5 at ₹20.
    expect(stock.body.data.sections[0].rows.find((x: { key: string }) => x.key === puffItemId)).toMatchObject({ qty: 5, value: "100.00" });
    const exp = await get("expenses").expect(200);
    expect(summary(exp)).toMatchObject({ "Expenses before GST": "1000.00", "GST on expenses": "180.00", "Biggest category": "Rent" });
    const staff = await get("staff").expect(200);
    const me = await t.prisma.staffProfile.findUniqueOrThrow({ where: { userId: cashier.userId } });
    expect(staff.body.data.sections[0].rows.find((x: { key: string }) => x.key === me.id)).toMatchObject({ bills: 1, billed: "315.00" });
  });

  it("downloads as CSV, Excel and PDF for those allowed to export", async () => {
    const csv = await get("sales", boss.accessToken, { format: "csv" }).expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toBe(`attachment; filename="sales-${d}-to-${d}.csv"`);
    expect(csv.text).toContain("Gross sales,315.00");
    const xlsx = await get("profit-loss", boss.accessToken, { format: "xlsx" }).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((xlsx.body as Buffer).subarray(0, 2).toString()).toBe("PK");
    const pdf = await get("tax", boss.accessToken, { format: "pdf" }).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");

    // The stock keeper can view reports but not download them.
    await get("sales", keeper.accessToken).expect(200);
    await get("sales", keeper.accessToken, { format: "csv" }).expect(403);
  });
});

describe("notification centre", () => {
  it("alerts stock keepers once about low stock, and emails the alert list", async () => {
    const b = await t.prisma.branch.create({ data: { code: `N${uniq()}`.slice(0, 10).toUpperCase(), name: "Aundh", addressLine1: "2 ITI Road", city: "Pune", state: "Maharashtra", stateCode: "27", pincode: "411007" } });
    const keeper = await createStaff(t, [{ code: "INVENTORY_MANAGER", branchId: b.id }], b.id);
    const cashier = await createStaff(t, [{ code: "CASHIER", branchId: b.id }], b.id);
    const item = await t.http.post("/api/v1/inventory/items").set(bearer(keeper.accessToken)).send({ kind: "RAW_MATERIAL", name: `Sugar ${uniq()}`, sku: `SG-${uniq()}`.toUpperCase(), unit: "KILOGRAM", reorderLevel: "5" }).expect(201);
    await t.http.post("/api/v1/inventory/adjustments").set(bearer(keeper.accessToken)).send({ inventoryItemId: item.body.data.id, direction: "IN", quantity: "2", unitCost: "45", reason: "Opening stock" }).expect(201);

    await t.http.put("/api/v1/notifications/settings").set(bearer(cashier.accessToken)).send({ emailTo: ["x@test.local"] }).expect(403);
    const set = await t.http.put("/api/v1/notifications/settings").set(bearer(owner)).send({ emailTo: ["alerts@test.local"], dailySummary: false, production: false }).expect(200);
    expect(set.body.data).toMatchObject({ lowStock: true, expiry: true, production: false, dailySummary: false, emailTo: ["alerts@test.local"], pushEnabled: false });

    const mailsBefore = t.mail.sent.length;
    const run = await t.http.post("/api/v1/notifications/alerts/run").set(bearer(owner)).expect(201);
    expect(run.body.data.lowStock).toBeGreaterThanOrEqual(1);
    const inbox = await t.http.get("/api/v1/me/notifications").set(bearer(keeper.accessToken)).expect(200);
    const alert = inbox.body.data.find((n: { type: string; body: string }) => n.type === "LOW_STOCK" && n.body.includes(item.body.data.name));
    expect(alert).toMatchObject({ body: expect.stringContaining("Aundh") });
    expect(alert.body).toContain("2 kilogram left");
    // The cashier isn't told about stock.
    const theirs = await t.http.get("/api/v1/me/notifications").set(bearer(cashier.accessToken)).expect(200);
    expect(theirs.body.data.filter((n: { type: string }) => n.type === "LOW_STOCK")).toHaveLength(0);
    expect(t.mail.sent.slice(mailsBefore).some((m) => m.to === "alerts@test.local" && m.text.includes(item.body.data.name))).toBe(true);

    // Nothing new on the next run.
    await t.http.post("/api/v1/notifications/alerts/run").set(bearer(owner)).expect(201);
    const again = await t.http.get("/api/v1/me/notifications").set(bearer(keeper.accessToken)).expect(200);
    expect(again.body.data.filter((n: { type: string; body: string }) => n.type === "LOW_STOCK" && n.body.includes(item.body.data.name))).toHaveLength(1);
    await t.http.put("/api/v1/notifications/settings").set(bearer(owner)).send({ emailTo: [] }).expect(200);
  });

  it("announces to recent customers who allow offers", async () => {
    const yes = await signUpCustomer(t);
    const no = await signUpCustomer(t);
    await t.http.patch("/api/v1/me").set(bearer(no.accessToken)).send({ promoOptIn: false }).expect(200);
    const size = await t.http.get("/api/v1/notifications/audience/ALL_CUSTOMERS").set(bearer(owner)).expect(200);
    expect(size.body.data.customers).toBeGreaterThan(0);

    await t.http.post("/api/v1/notifications/broadcast").set(bearer(owner)).send({ title: "Fresh plum cakes", body: "Christmas plum cakes are in. Pre-order now.", audience: "ALL_CUSTOMERS", channels: ["PUSH"] }).expect(422);
    const sent = await t.http.post("/api/v1/notifications/broadcast").set(bearer(owner)).send({ title: "Fresh plum cakes", body: "Christmas plum cakes are in. Pre-order now.", audience: "ALL_CUSTOMERS", channels: ["IN_APP"], link: "/products/plum-cake" }).expect(201);
    expect(sent.body.data.recipients).toBe(size.body.data.customers);

    const mine = await t.http.get("/api/v1/me/notifications").set(bearer(yes.accessToken)).expect(200);
    expect(mine.body.data[0]).toMatchObject({ type: "PROMOTION", title: "Fresh plum cakes", data: { link: "/products/plum-cake" } });
    const theirs = await t.http.get("/api/v1/me/notifications").set(bearer(no.accessToken)).expect(200);
    expect(theirs.body.data.filter((n: { type: string }) => n.type === "PROMOTION")).toHaveLength(0);

    const history = await t.http.get("/api/v1/notifications/broadcasts").set(bearer(owner)).expect(200);
    expect(history.body.data[0]).toMatchObject({ id: sent.body.data.id, title: "Fresh plum cakes", audienceLabel: "All customers", inbox: sent.body.data.recipients, push: null });
    const recent = await t.http.get("/api/v1/notifications/audience/ORDERED_LAST_30_DAYS").set(bearer(owner)).expect(200);
    expect(recent.body.data.customers).toBeLessThan(size.body.data.customers);
  });
});
