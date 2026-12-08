import { expect, test } from "@playwright/test";
import { fixture, signIn } from "./fixtures";

test("adjust a customer's points, then block and unblock them", async ({ page }) => {
  const { customer } = fixture();
  await signIn(page);
  await page.goto("/customers");
  await page.getByLabel("Search customers").fill(customer.email);
  await page.getByTestId("customer-row").getByRole("link", { name: customer.name }).click();
  await expect(page.getByRole("heading", { name: customer.name })).toBeVisible();
  await expect(page.getByTestId("points-balance")).toHaveText("0");

  await page.getByRole("button", { name: "Adjust points" }).click();
  const dlg = page.getByRole("dialog", { name: "Adjust loyalty points" });
  await dlg.getByLabel("Points").fill("25");
  await dlg.getByLabel(/Reason/).fill("Sorry for the late delivery");
  await dlg.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("points-balance")).toHaveText("25");
  await expect(page.getByText("Sorry for the late delivery")).toBeVisible();

  await page.getByRole("button", { name: "Block" }).click();
  const blk = page.getByRole("dialog", { name: "Block customer" });
  await blk.getByLabel(/Reason/).fill("Repeated fake orders");
  await blk.getByRole("button", { name: "Block customer" }).click();
  await expect(page.getByText("Blocked", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Unblock" }).click();
  const un = page.getByRole("dialog", { name: "Unblock customer" });
  await un.getByLabel(/Reason/).fill("Cleared after a call");
  await un.getByRole("button", { name: "Unblock" }).click();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
});

test("set the branch state, add a holiday and change a role's permissions", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByText(/billed as inter-state/)).toBeVisible();
  await page.getByLabel("Address line 1").fill("21 FC Road, Shivajinagar");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").selectOption("Maharashtra");
  await page.getByLabel("PIN code").fill("411004");
  await page.getByRole("button", { name: "Save branch" }).click();
  await expect(page.getByText(/billed as inter-state/)).toHaveCount(0);

  await page.goto("/store");
  const next = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Date").fill(next);
  await page.getByLabel("Reason").fill("Staff outing");
  await page.getByRole("button", { name: "Add holiday" }).click();
  await expect(page.getByText(/Staff outing/)).toBeVisible();

  await page.goto("/roles");
  await page.getByRole("button", { name: /^Cashier/ }).click();
  const box = page.getByRole("group", { name: "Orders" }).getByRole("checkbox", { name: /^Refund/ });
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByRole("button", { name: "Save permissions" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await page.getByRole("button", { name: /^Cashier/ }).click();
  await expect(page.getByRole("group", { name: "Orders" }).getByRole("checkbox", { name: /^Refund/ })).toBeChecked();
});
