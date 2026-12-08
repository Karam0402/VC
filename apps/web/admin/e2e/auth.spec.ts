import { expect, test } from "@playwright/test";
import { fixture, OWNER, signIn } from "./fixtures";

test("signed-out staff are sent to sign in, then back where they were going", async ({ page }) => {
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/login\?next=(%2F|\/)orders/);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/incorrect|invalid/i)).toBeVisible();
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/orders/);
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
});

test("customer accounts can't use the staff dashboard", async ({ page }) => {
  const { customer } = fixture();
  await page.goto("/login");
  await page.getByLabel("Email").fill(customer.email);
  await page.getByLabel("Password").fill(customer.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/staff/i).first()).toBeVisible();
  await expect(page.getByTestId("staff-name")).toHaveCount(0);
});

test("overview shows today's numbers and the owner's full menu", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByTestId("kpi-orders")).toContainText("1");
  for (const item of ["Orders", "Customers", "Products", "Coupons", "Store & delivery", "Roles & permissions"]) {
    await expect(page.getByRole("navigation").getByRole("link", { name: item, exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: /Sign out/ }).click();
  await expect(page).toHaveURL(/\/login/);
});
