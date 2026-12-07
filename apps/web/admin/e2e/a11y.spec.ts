import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fixture, signIn } from "./fixtures";

// Automated WCAG 2.1 A/AA checks (axe-core) on every main screen. Automated checks catch
// about a third of accessibility problems; keyboard and screen-reader passes are in the report.
async function audit(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations.map((v) => `${path} ${v.id} (${v.impact}): ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
}

test("sign-in page has no WCAG A/AA violations", async ({ page }) => {
  expect(await audit(page, "/login")).toEqual([]);
});

test("main admin screens have no WCAG A/AA violations", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page);
  const f = fixture();
  const paths = ["/", "/pos", "/orders", `/orders/${f.orderId}`, "/customers", "/coupons", "/kitchen", "/production", "/inventory", "/purchases", "/my-day", "/staff", "/reports", "/expenses", "/notifications", "/products", `/products/${f.productId}`, "/categories", "/banners", "/reviews", "/store", "/settings", "/roles"];
  const found: string[] = [];
  for (const p of paths) found.push(...(await audit(page, p)));
  expect(found).toEqual([]);
});
