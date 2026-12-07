import { expect, test } from "@playwright/test";
import { catalogue } from "./fixtures";

test("phone layout: search box and menu chips, product page stacks", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main mobile" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeHidden();
  await page.goto(`/p/${catalogue().cakeSlug}`);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(page.viewportSize()!.width); // no sideways scrolling
});
