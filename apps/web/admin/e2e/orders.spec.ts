import { expect, test } from "@playwright/test";
import { fixture, signIn } from "./fixtures";

test("staff take a delivery order from new to delivered", async ({ page }) => {
  const { orderNumber, customer } = fixture();
  await signIn(page);
  await page.goto("/orders?status=PLACED");
  const row = page.getByTestId("order-row").filter({ hasText: orderNumber });
  await expect(row).toContainText(customer.name);
  await row.getByRole("link", { name: orderNumber }).click();

  await expect(page.getByRole("heading", { name: orderNumber })).toBeVisible();
  await expect(page.getByText("Please write Happy Birthday")).toBeVisible();
  const status = page.getByTestId("order-status").first();

  for (const [button, label] of [
    ["Confirm order", "Confirmed"],
    ["Accept for kitchen", "Accepted"],
    ["Start preparing", "Being prepared"],
    ["Mark ready", "Packed"],
  ] as const) {
    await page.getByRole("button", { name: button }).click();
    await expect(status).toContainText(label);
  }

  await page.getByRole("button", { name: "Send out for delivery" }).click();
  const dialog = page.getByRole("dialog", { name: "Send out for delivery" });
  await dialog.getByLabel("Delivery person").fill("Ramesh");
  await dialog.getByLabel("Phone").fill("9822012345");
  await dialog.getByRole("button", { name: "Send out" }).click();
  await expect(status).toContainText(/out for delivery/i);
  await expect(page.getByText(/Delivery person: Ramesh/)).toBeVisible();

  await page.getByRole("button", { name: "Mark completed" }).click();
  await expect(status).toContainText("Delivered");
  await expect(page.getByRole("button", { name: /Cancel order/ })).toHaveCount(0);
  await expect(page.getByTestId("order-history")).toContainText("Out for delivery");

  const download = page.waitForEvent("download");
  await page.getByTestId("download-invoice").click();
  expect((await download).suggestedFilename()).toMatch(/^invoice-.*\.pdf$/);
});

test("the orders list searches by order number and exports CSV", async ({ page }) => {
  const { orderNumber } = fixture();
  await signIn(page);
  await page.goto("/orders");
  await page.getByLabel("Search orders").fill(orderNumber);
  await expect(page.getByTestId("order-row")).toHaveCount(1);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^orders-.*\.csv$/);
  const csv = await new Response((await file.createReadStream()) as unknown as ReadableStream).text();
  expect(csv).toContain("Order,Placed,Status");
  expect(csv).toContain(orderNumber);

  await page.getByLabel("Search orders").fill("NO-SUCH-ORDER");
  await expect(page.getByText("No orders match these filters.")).toBeVisible();
});
