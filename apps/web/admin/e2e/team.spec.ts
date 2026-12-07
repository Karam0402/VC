import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures";

test.describe.configure({ mode: "serial" });

const BAKER = { name: "Ravi Kulkarni", email: "ravi.baker@e2e.local", password: "BakeBread1" };
const nowIst = (offsetMin: number) => new Date(Date.now() + (330 + offsetMin) * 60_000).toISOString().slice(11, 16);

async function signOut(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
}

test("add a baker, roster and task them; they check in and tick it off from My day", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Staff", exact: true }).click();
  await page.getByRole("button", { name: "Add staff member" }).click();
  const add = page.getByRole("dialog", { name: "Add staff member" });
  await add.getByLabel("Full name").fill(BAKER.name);
  await add.getByLabel("Job title").fill("Baker");
  await add.getByLabel("Email").fill(BAKER.email);
  await add.getByLabel("First password").fill(BAKER.password);
  await add.getByLabel("Monthly pay (₹)").fill("22000");
  await add.getByRole("checkbox", { name: "Bakery Staff" }).check();
  await add.getByRole("button", { name: "Create account" }).click();
  const row = page.getByTestId("staff-row").filter({ hasText: BAKER.name });
  await expect(row).toContainText("Bakery Staff");
  await expect(row).toContainText("₹22,000");
  await expect(row).toContainText("Never signed in");

  // A shift that started a few minutes ago.
  await page.getByRole("link", { name: "Roster" }).click();
  await page.getByRole("button", { name: "Add shifts" }).click();
  const sh = page.getByRole("dialog", { name: "Add shifts" });
  await sh.getByRole("checkbox", { name: BAKER.name }).check();
  const start = nowIst(-5);
  const end = start < "22:00" ? "23:30" : "23:59";
  // Past days are disabled, so the first day that can be ticked is today.
  await sh.locator('fieldset:has-text("Which days") input[type="checkbox"]:enabled').first().check();
  await sh.getByLabel("Starts").fill(start);
  await sh.getByLabel("Ends").fill(end);
  await sh.getByLabel("Shift name (optional)").fill("Morning bake");
  await sh.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("shift").filter({ hasText: "Morning bake" })).toContainText(`${start}–${end}`);

  await page.getByRole("link", { name: "Tasks" }).click();
  await page.getByRole("button", { name: "New task" }).click();
  const tk = page.getByRole("dialog", { name: "New task" });
  await tk.getByLabel("What needs doing").fill("Prove 40 pav buns for lunch");
  await tk.getByLabel("Assign to").selectOption({ label: `${BAKER.name} · Baker` });
  await tk.getByLabel("Priority").selectOption("HIGH");
  await tk.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("task-row")).toContainText("Prove 40 pav buns for lunch");
  await signOut(page);

  // The baker's day.
  await signIn(page, BAKER.email, BAKER.password);
  await expect(page.getByTestId("bell")).toHaveAccessibleName("Notifications, 1 unread");
  await page.getByTestId("bell").click();
  await expect(page.getByTestId("inbox-item").first()).toContainText("New task for you");
  await page.getByTestId("inbox-item").first().click();
  await expect(page).toHaveURL(/\/my-day/);
  await expect(page.getByTestId("attendance-state")).toHaveText("Not checked in");
  await expect(page.getByText("Morning bake")).toBeVisible();
  await page.getByRole("button", { name: "Check in" }).click();
  await expect(page.getByTestId("attendance-state")).toContainText("Checked in at");
  await page.getByRole("checkbox", { name: 'Mark "Prove 40 pav buns for lunch" done' }).click();
  await expect(page.getByRole("checkbox", { name: 'Mark "Prove 40 pav buns for lunch" done' })).toBeChecked();
  // Bakers don't see the team list.
  await expect(page.getByRole("link", { name: "Staff", exact: true })).toHaveCount(0);
  await signOut(page);

  // The owner sees them present.
  await signIn(page);
  await page.goto("/staff/attendance");
  await expect(page.getByTestId("attendance-row").filter({ hasText: BAKER.name })).toContainText("Present");
});

test("record an expense and see it in profit and loss, then download the report", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Expenses" }).click();
  await page.getByRole("button", { name: "Add expense" }).click();
  const ex = page.getByRole("dialog", { name: "Add expense" });
  await ex.getByLabel("Category").selectOption({ label: "Electricity" });
  await ex.getByLabel("Amount before GST (₹)").fill("4200");
  await ex.getByLabel("GST paid (₹)").fill("756");
  await ex.getByLabel("Paid by").selectOption("UPI");
  await ex.getByLabel("Paid to (optional)").fill("MSEDCL");
  await expect(ex).toContainText("₹4,956");
  await ex.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("expense-row").filter({ hasText: "MSEDCL" })).toContainText("₹4,956");

  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByTestId("report")).toContainText("Sales summary");
  await expect(page.getByTestId("report-chart")).toBeVisible();
  await page.getByRole("navigation", { name: "Reports" }).getByRole("button", { name: "Expenses" }).click();
  await expect(page.getByTestId("report")).toContainText("Electricity");
  await page.getByRole("navigation", { name: "Reports" }).getByRole("button", { name: "Profit and loss" }).click();
  const statement = page.getByRole("region", { name: "Statement" });
  await expect(statement).toContainText("Less electricity");
  await expect(statement).toContainText("-₹4,200");

  const download = page.waitForEvent("download");
  await page.getByRole("group", { name: "Download" }).getByRole("button", { name: "Excel" }).click();
  expect((await download).suggestedFilename()).toMatch(/^profit-loss-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.xlsx$/);
});

test("turn off an alert and announce a new cake to customers", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Notifications" }).click();
  const daily = page.getByRole("switch", { name: "Daily sales summary" });
  await expect(daily).toBeChecked();
  await daily.click({ force: true });
  await expect(daily).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Daily sales summary" })).not.toBeChecked();

  await expect(page.getByTestId("audience-size")).toContainText("customers");
  await page.getByLabel("Title").fill("Plum cakes are here");
  await page.getByLabel("Message").fill("Our Christmas plum cakes are out of the oven. Order today for delivery tomorrow.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("status")).toContainText("Sent to");
  await expect(page.getByTestId("broadcast-row").first()).toContainText("Plum cakes are here");
});

test("a staff member changes their own password from My day", async ({ page }) => {
  await signIn(page, BAKER.email, BAKER.password);
  await page.goto("/my-day");
  await page.getByRole("button", { name: "Change my password" }).click();
  await page.getByLabel("Current password").fill("wrong-Password1");
  await page.getByLabel("New password").fill("Fresh2Loaves");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page.getByLabel("Current password").fill(BAKER.password);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("status")).toContainText("Password changed");
  await signOut(page);
  await signIn(page, BAKER.email, "Fresh2Loaves");
  await expect(page.getByTestId("staff-name")).toBeVisible();
});
