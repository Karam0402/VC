import { expect, test } from "@playwright/test";
import { catalogue } from "./fixtures";

test("home shows categories and product rails from the API", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Test Bakery" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Featured" })).toBeVisible();
  await expect(page.getByTestId("product-card").filter({ hasText: "Chocolate Truffle Cake" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Birthday Cakes" }).first()).toBeVisible();
});

test("menu, category filters and search", async ({ page }) => {
  await page.goto("/menu/bakery");
  await expect(page.getByRole("heading", { name: "Bakery", level: 1 })).toBeVisible();
  await expect(page.getByTestId("product-card")).toHaveCount(3);

  await page.goto(`/c/${catalogue().bakeryCategorySlug}`);
  await expect(page.getByRole("heading", { name: "Birthday Cakes" })).toBeVisible();
  await expect(page.getByTestId("product-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Veg", exact: true }).click();
  await expect(page).toHaveURL(/diet=VEG/);
  await expect(page.getByTestId("product-card")).toHaveCount(1);
  await expect(page.getByTestId("product-card")).toContainText("Pineapple Delight Cake");

  await page.getByRole("searchbox").or(page.getByPlaceholder("Search cakes, snacks, meals…")).first().fill("samosa");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=samosa/);
  await expect(page.getByTestId("product-card")).toHaveCount(1);
  await expect(page.getByTestId("product-card")).toContainText("Punjabi Samosa");

  await page.goto("/search?q=zzznothing");
  await expect(page.getByText("No items match these filters.")).toBeVisible();
});

test("product page: variants, add-ons, live total, SEO tags", async ({ page }) => {
  await page.goto(`/p/${catalogue().cakeSlug}`);
  await expect(page).toHaveTitle(/Chocolate Truffle Cake \| Test Bakery/);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Chocolate Truffle Cake" })).toBeVisible();
  await expect(page.getByTestId("line-total")).toContainText("₹1,099");

  await page.getByText("500 g").click();
  await expect(page.getByTestId("line-total")).toContainText("₹599");
  await page.getByRole("checkbox", { name: "Candles" }).check();
  await page.getByRole("button", { name: "More Gift card" }).click();
  await page.getByRole("button", { name: "More Gift card" }).click();
  await expect(page.getByTestId("line-total")).toContainText("₹719"); // 599 + 20 + 2×50
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await expect(page.getByTestId("line-total")).toContainText("₹1,438");
  await expect(page.getByText("No reviews yet.")).toBeVisible();
});

test("unknown product shows the not-found page", async ({ page }) => {
  const res = await page.goto("/p/does-not-exist");
  expect(res?.status()).toBe(404);
  await expect(page.getByText("We couldn’t find that page")).toBeVisible();
});

test("custom cake builder prices the cake live", async ({ page }) => {
  await page.goto("/cakes/custom");
  await expect(page.getByRole("heading", { name: "Design your cake" })).toBeVisible();
  await page.getByRole("radio", { name: /Red Velvet/ }).click();
  await page.getByRole("radio", { name: /^1\.5 kg/ }).click();
  await expect(page.getByTestId("cake-total")).toContainText("₹1,800"); // 1.5 × 1200
  await page.getByRole("radio", { name: /Eggless/ }).click();
  await page.getByRole("radio", { name: /Heart/ }).click();
  await page.getByRole("radio", { name: /Photo Cake/ }).click();
  await expect(page.getByTestId("cake-total")).toContainText("₹2,210"); // 1800 + 60 + 100 + 250
  await page.getByRole("radio", { name: /^Vanilla/ }).click();
  await expect(page.getByTestId("cake-total")).toContainText("₹1,760"); // falls back to ₹900/kg base: 1350 + 410
  await page.getByLabel("Message on cake").fill("Happy Birthday Riya!");
  await expect(page.getByTestId("cake-summary")).toContainText("“Happy Birthday Riya!”");
});
