import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { catalogue, createCustomer } from "./fixtures";

// Automated WCAG 2.1 A/AA checks (axe-core) on the shop's pages, signed out and signed in.
async function audit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations.map((v) => `${path} ${v.id} (${v.impact}): ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

test("shop pages have no WCAG A/AA violations", async ({ page }) => {
  test.setTimeout(180_000);
  const cat = catalogue();
  const found: string[] = [];
  for (const p of ["/", "/menu/bakery", "/menu/food", `/c/${cat.bakeryCategorySlug}`, `/p/${cat.cakeSlug}`, `/p/${cat.customCakeSlug}`, "/cakes/custom", "/search?q=cake", "/cart", "/login", "/register", "/forgot-password"]) found.push(...(await audit(page, p)));

  // Signed in, with something in the cart so checkout shows its full form.
  const c = await createCustomer();
  await page.goto("/login");
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email").fill(c.email);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("account-link")).toBeVisible();
  await page.goto(`/p/${cat.cakeSlug}`);
  await page.getByRole("button", { name: /Add to cart/ }).first().click();
  await expect(page.getByTestId("cart-count")).not.toHaveText("0");
  for (const p of ["/cart", "/checkout", "/account", "/account/orders", "/account/addresses", "/account/wishlist", "/account/rewards", "/account/security"]) found.push(...(await audit(page, p)));
  expect(found).toEqual([]);
});
