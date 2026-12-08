import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures";

test("create a product with two sizes, then take it off sale", async ({ page }) => {
  await signIn(page);
  await page.goto("/products/new");
  await page.getByLabel("Name", { exact: true }).fill("Mango Mousse Cake");
  await page.getByLabel("Category").selectOption({ label: "Birthday Cakes" });
  await page.getByLabel("Short description").fill("Alphonso mango mousse on a vanilla sponge.");

  await page.getByLabel("SKU").fill("ADM-MANGO-H");
  await page.getByLabel("MRP (₹)").fill("600");
  await page.getByLabel("Selling price (₹)").fill("650");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page.getByText("Selling price cannot exceed MRP")).toBeVisible();
  await page.getByLabel("Selling price (₹)").fill("560");

  await page.getByRole("button", { name: "Add option" }).click();
  await page.getByLabel("Option name").nth(1).fill("1 kg");
  await page.getByLabel("SKU").nth(1).fill("ADM-MANGO-F");
  await page.getByLabel("MRP (₹)").nth(1).fill("1100");
  await page.getByLabel("Selling price (₹)").nth(1).fill("1050");
  await page.getByRole("button", { name: "Save product" }).click();

  await expect(page.getByRole("heading", { name: "Mango Mousse Cake" })).toBeVisible();
  await expect(page.getByTestId("variant-row")).toHaveCount(2);

  await page.getByRole("button", { name: "Add add-on" }).click();
  const dialog = page.getByRole("dialog", { name: "Add add-on" });
  await dialog.getByLabel("Name").fill("Candles");
  await dialog.getByLabel("Price (₹)").fill("20");
  await dialog.getByRole("button", { name: "Save add-on" }).click();
  await expect(page.getByText(/Candles · ₹20/)).toBeVisible();

  await page.getByRole("link", { name: "← Products" }).click();
  await page.getByLabel("Search products").fill("Mango Mousse");
  const row = page.getByTestId("product-row").filter({ hasText: "Mango Mousse Cake" });
  await expect(row).toBeVisible();
  await row.getByText("On", { exact: true }).click();
  await expect(row.getByRole("switch")).not.toBeChecked();
  await expect(row.getByText("Off", { exact: true })).toBeVisible();
});

test("add a category and a coupon", async ({ page }) => {
  await signIn(page);
  await page.goto("/categories");
  await page.getByRole("button", { name: "New category" }).click();
  const cat = page.getByRole("dialog", { name: "New category" });
  await cat.getByLabel("Name").fill("Festive Sweets");
  await cat.getByLabel("Menu").selectOption("BAKERY");
  await cat.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByTestId("category-row").filter({ hasText: "Festive Sweets" })).toBeVisible();

  await page.goto("/coupons");
  await page.getByRole("button", { name: "New coupon" }).click();
  const c = page.getByRole("dialog", { name: "New coupon" });
  await c.getByLabel("Code").fill("DIWALI20");
  await c.getByLabel("Title").fill("20% off for Diwali");
  await c.getByLabel("Percent").fill("20");
  await c.getByLabel("Max discount (₹)").fill("200");
  await c.getByLabel("Min order (₹)").fill("500");
  await c.getByRole("button", { name: "Save coupon" }).click();
  const row = page.getByTestId("coupon-row").filter({ hasText: "DIWALI20" });
  await expect(row).toContainText("20% off (up to ₹200) on ₹500");
  await expect(row).toContainText("Live");
});
