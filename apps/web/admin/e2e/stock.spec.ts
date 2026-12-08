import { expect, test, type Locator, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { apiCall, login, OWNER, signIn } from "./fixtures";

test.describe.configure({ mode: "serial" });

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);

async function pickItem(scope: Locator, label: string, text: string) {
  await scope.getByLabel(label).fill(text);
  await scope.getByRole("option", { name: new RegExp(text) }).first().click();
}

async function selectByText(page: Page, selector: string, text: string) {
  const value = await page.locator(`${selector} option`, { hasText: text }).first().getAttribute("value");
  await page.locator(selector).selectOption(value!);
}

test("add a raw material, order it, receive it with an expiry, then bill and pay the supplier", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Stock" }).click();
  await page.getByRole("button", { name: "Add stock item" }).click();
  const add = page.getByRole("dialog", { name: "Add stock item" });
  await add.getByLabel("Name").fill("Amul butter");
  await add.getByLabel("SKU").fill("rm-butter");
  await add.getByLabel("Counted in").selectOption("KILOGRAM");
  await add.getByLabel("Reorder when below").fill("5");
  await add.getByLabel("Category").fill("Dairy");
  await add.getByRole("switch", { name: /Perishable/ }).check({ force: true });
  await add.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByRole("heading", { name: "Amul butter" })).toBeVisible();
  await expect(page.getByTestId("on-hand")).toHaveText("0 kg");
  const itemUrl = page.url();

  await page.getByRole("link", { name: "Purchasing" }).click();
  await page.getByRole("link", { name: "Suppliers" }).click();
  await page.getByRole("button", { name: "Add supplier" }).click();
  const sup = page.getByRole("dialog", { name: "Add supplier" });
  await sup.getByLabel("Business name").fill("Pune Dairy Supplies");
  await sup.getByLabel("Mobile").fill("9822012345");
  await sup.getByLabel("Pay within (days)").fill("15");
  await sup.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("supplier-row")).toContainText("Pune Dairy Supplies");

  await page.getByRole("link", { name: "Purchase orders" }).click();
  await page.getByRole("button", { name: "New purchase order" }).click();
  const po = page.getByRole("dialog", { name: "New purchase order" });
  await po.getByLabel("Supplier", { exact: true }).selectOption({ label: "Pune Dairy Supplies" });
  await pickItem(po, "Add item", "Amul butter");
  await po.getByLabel("Amul butter quantity (kg)").fill("10");
  await po.getByLabel("Amul butter price").fill("450");
  await po.getByLabel("Amul butter GST").selectOption("12");
  await expect(po).toContainText("₹5,040");
  await po.getByRole("button", { name: "Save draft" }).click();

  const detail = page.getByTestId("po-detail");
  await expect(detail).toContainText("Draft");
  await detail.getByRole("button", { name: "Mark as ordered" }).click();
  await expect(detail).toContainText("Ordered");
  await detail.getByRole("button", { name: "Receive goods" }).click();
  await page.getByLabel("Amul butter delivered").fill("10");
  await page.getByLabel("Amul butter rejected").fill("1");
  await page.getByLabel("Amul butter use by").fill(inDays(20));
  await page.getByRole("button", { name: "Add to stock" }).click();
  await expect(page.getByTestId("po-detail")).toContainText("Part received");
  await page.keyboard.press("Escape");

  await page.goto(itemUrl);
  await expect(page.getByTestId("on-hand")).toHaveText("9 kg");
  await expect(page.getByTestId("batch-row")).toHaveCount(1);
  await expect(page.getByTestId("movement-row").first()).toContainText("Goods received");

  await page.goto("/purchases/bills");
  await page.getByRole("button", { name: "Add supplier bill" }).click();
  const bill = page.getByRole("dialog", { name: "Add supplier bill" });
  await bill.getByLabel("Supplier", { exact: true }).selectOption({ label: "Pune Dairy Supplies" });
  await selectByText(page, "#bill-grn", "GRN/");
  await expect(bill.getByLabel("Amount before GST (₹)")).toHaveValue("4050.00");
  await bill.getByLabel("Supplier's bill number").fill("PDS-101");
  await bill.getByLabel("GST (₹)", { exact: true }).fill("486");
  await bill.getByRole("button", { name: "Save bill" }).click();
  await expect(page.getByTestId("bill-row")).toContainText("PDS-101");
  await expect(page.getByTestId("outstanding")).toContainText("₹4,536");

  await page.getByTestId("bill-row").getByRole("button", { name: "Pay" }).click();
  const pay = page.getByRole("dialog", { name: /Pay Pune Dairy Supplies/ });
  await expect(pay.getByLabel("Amount (₹)")).toHaveValue("4536.00");
  await pay.getByLabel("Reference (UTR, cheque no.)").fill("UTR123456");
  await pay.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText("Nothing to pay. All supplier bills are settled.")).toBeVisible();
});

test("write a recipe, bake a batch that uses the butter, and pass its quality check", async ({ page }) => {
  await signIn(page);
  await page.goto("/production/recipes");
  await page.getByRole("button", { name: "New recipe" }).click();
  const r = page.getByRole("dialog", { name: "New recipe" });
  await r.getByLabel("Product").selectOption({ label: "Black Forest Cake" });
  await r.getByLabel("One batch makes").fill("1");
  await pickItem(r, "Add ingredient", "Amul butter");
  await r.getByLabel("Amul butter quantity").fill("0.25");
  await r.getByRole("button", { name: "Save recipe" }).click();
  const row = page.getByTestId("recipe-row").filter({ hasText: "Black Forest Cake" });
  // 0.25 kg at ₹450/kg.
  await expect(row).toContainText("₹112.50");

  await page.goto("/production");
  await page.getByRole("button", { name: "New production order" }).click();
  const o = page.getByRole("dialog", { name: "New production order" });
  await selectByText(page, "#prd-add", "Black Forest Cake");
  await o.getByRole("button", { name: "Add", exact: true }).click();
  await o.getByLabel("Quantity").fill("2");
  await o.getByRole("button", { name: "Create order" }).click();
  const card = page.getByTestId("production-order").first();
  await expect(card).toContainText("Planned");
  await card.getByText("Ingredients from the stores").click();
  await expect(card).toContainText("need 0.5 kg, have 9 kg");
  await card.getByRole("button", { name: "Start baking" }).click();
  await expect(card).toContainText("Baking");
  await card.getByRole("button", { name: "Record what was made" }).click();
  const done = page.getByRole("dialog", { name: /^Finish PRD\// });
  await done.getByLabel("Good").fill("2");
  await done.getByRole("button", { name: "Save and stock" }).click();
  await expect(card).toContainText("Awaiting check");
  await expect(card).toContainText("made 2");
  await card.getByRole("button", { name: "Passed: ready for sale" }).click();
  await expect(card).toContainText("Ready for sale");

  await page.goto("/inventory");
  await expect(page.getByTestId("stock-row").filter({ hasText: "Amul butter" })).toContainText("8.5 kg");
});

test("a counter bill shows up on the kitchen display and is bumped through to handed over", async ({ page }) => {
  const token = await login(OWNER.email, OWNER.password);
  const branches = await apiCall<{ data: Array<{ id: string }> }>("/inventory/branches", { token });
  const branchId = branches.data[0]!.id;
  const code = `KDS${Date.now() % 10000}`;
  const tills = await apiCall<{ data: Array<{ id: string; code: string }> }>(`/admin/branches/${branchId}/terminals`, { token, body: { code, name: "Kitchen test till" } });
  const till = { data: tills.data.find((x) => x.code === code)! };
  const boot = await apiCall<{ data: { session: { id: string } | null } }>("/pos/bootstrap", { token });
  const sessionId = boot.data.session?.id ?? (await apiCall<{ data: { id: string } }>("/pos/sessions", { token, body: { terminalId: till.data.id, openingCash: "500.00" } })).data.id;
  const products = await apiCall<{ data: Array<{ variants: Array<{ id: string }> }> }>("/production/products?q=Black%20Forest", { token });
  const variantId = products.data[0]!.variants[0]!.id;

  await signIn(page);
  await page.goto("/kitchen");
  await expect(page.getByTestId("kds-live")).toHaveText("Live");
  const before = await page.getByTestId("kds-ticket").count();

  const sale = await apiCall<{ data: { billNumber: string } }>("/pos/sales", { token, headers: { "Idempotency-Key": randomUUID() }, body: { sessionId, items: [{ variantId, quantity: 1 }], payments: [{ method: "CASH", amount: "520.00" }] } });
  const num = `C${Number(sale.data.billNumber.split("/").pop())}`;
  // Pushed over the socket: no reload.
  const ticket = page.getByRole("article", { name: `Ticket ${num}`, exact: true });
  await expect(ticket).toBeVisible();
  await expect(page.getByTestId("kds-ticket")).toHaveCount(before + 1);
  await expect(page.getByRole("region", { name: "New" })).toContainText(num);
  await ticket.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("region", { name: "Cooking" })).toContainText(num);
  await ticket.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(page.getByRole("region", { name: "Ready to hand over" })).toContainText(num);
  await ticket.getByRole("button", { name: "Handed over" }).click();
  await expect(ticket).toHaveCount(0);
  await page.getByRole("button", { name: "Recently handed over" }).click();
  await expect(page.getByRole("article", { name: `Ticket ${num}`, exact: true })).toBeVisible();
});
