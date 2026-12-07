import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures";

test.describe.configure({ mode: "serial" });

test("add a till, open a shift, bill with change, hold and recall, split UPI and cash", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/settings");
  await page.getByLabel("Till name").fill("Front counter");
  await page.getByLabel("Till code").fill("fc1");
  await page.getByRole("button", { name: "Add till" }).click();
  await expect(page.getByTestId("till-list")).toContainText("Front counter");
  await expect(page.getByTestId("till-list")).toContainText("FC1");

  await page.getByRole("link", { name: "Point of sale" }).click();
  await expect(
    page.getByRole("heading", { name: "Start your shift" }),
  ).toBeVisible();
  await page.getByLabel("Front counter").check();
  await page.getByLabel("Opening cash (₹)").fill("1000");
  await page.getByRole("button", { name: "Open shift" }).click();
  await expect(page.getByTestId("shift-till")).toHaveText("Front counter");

  // Scan by SKU, then add one more from the grid.
  await page.getByLabel("Search or scan barcode").fill("ADM-BF-H");
  await page.getByLabel("Search or scan barcode").press("Enter");
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
  await page.getByRole("button", { name: "One more" }).click();
  await expect(page.getByTestId("line-qty")).toHaveText("2");
  await expect(page.getByTestId("bill-total")).toHaveText("₹1,040");

  await page.getByRole("button", { name: /^Pay ₹1,040/ }).click();
  const pay = page.getByRole("dialog", { name: /Take payment/ });
  await pay.getByLabel("Amount for payment 1").fill("1100");
  await expect(pay.getByTestId("pay-change")).toHaveText("₹60");
  await pay.getByRole("button", { name: "Complete bill" }).click();
  const receipt = page.getByRole("dialog", { name: "Receipt" });
  await expect(receipt.getByTestId("receipt-text")).toContainText(
    /TAX INVOICE|BILL OF SUPPLY/,
  );
  await expect(receipt.getByTestId("receipt-text")).toContainText("BILL/MAIN/");
  await expect(receipt.getByTestId("receipt-text")).toContainText(
    "Black Forest Cake",
  );
  await receipt.getByRole("button", { name: "New bill" }).click();
  await expect(page.getByTestId("cart-line")).toHaveCount(0);

  // Hold a bill for a customer still choosing, then recall it.
  await page
    .getByTestId("pos-product")
    .filter({ hasText: "Black Forest Cake" })
    .click();
  await page.getByRole("button", { name: "Hold", exact: true }).click();
  const hold = page.getByRole("dialog", { name: "Hold this bill" });
  await hold.getByLabel("Name for this bill").fill("Table 4");
  await hold.getByRole("button", { name: "Hold bill" }).click();
  await expect(page.getByTestId("held-button")).toHaveText("Held bills (1)");
  await expect(page.getByTestId("cart-line")).toHaveCount(0);
  await page.getByTestId("held-button").click();
  await page
    .getByRole("dialog", { name: "Bills on hold" })
    .getByRole("button", { name: "Recall" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Bill: Table 4" }),
  ).toBeVisible();
  await expect(page.getByTestId("bill-total")).toHaveText("₹520");

  // Split: ₹200 by UPI, the rest in cash.
  await page.getByRole("button", { name: /^Pay ₹520/ }).click();
  const pay2 = page.getByRole("dialog", { name: /Take payment/ });
  await pay2.getByRole("radio", { name: "UPI" }).click();
  await pay2.getByLabel("Amount for payment 1").fill("200");
  await pay2.getByLabel("UPI reference").fill("412345678901");
  await expect(pay2.getByTestId("pay-left")).toHaveText("₹320");
  await pay2
    .getByRole("button", { name: "+ Split with another payment" })
    .click();
  await pay2
    .getByTestId("tender")
    .nth(1)
    .getByRole("radio", { name: "Cash" })
    .click();
  await pay2
    .getByTestId("tender")
    .nth(1)
    .getByRole("button", { name: "Exact ₹320" })
    .click();
  await pay2.getByRole("button", { name: "Complete bill" }).click();
  await expect(
    page.getByRole("dialog", { name: "Receipt" }).getByTestId("receipt-text"),
  ).toContainText("UPI");
  await page
    .getByRole("dialog", { name: "Receipt" })
    .getByRole("button", { name: "New bill" })
    .click();
  await expect(page.getByTestId("held-button")).toHaveText("Held bills (0)");
});

test("return an item for a credit note, then close the shift and see the day", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/pos/bills");
  await expect(page.getByTestId("bill-row")).toHaveCount(2);
  // Oldest bill (2 cakes, paid in cash) is listed last.
  await page.getByTestId("bill-row").last().click();
  const bill = page.getByRole("dialog", { name: /^BILL\// });
  await bill.getByRole("button", { name: "Return items" }).click();
  await bill.getByLabel(/Return quantity for Black Forest Cake/).fill("1");
  await bill.getByLabel("Reason").fill("Box damaged");
  await bill
    .getByRole("button", { name: "Refund and issue credit note" })
    .click();
  await expect(bill.getByTestId("bill-refunded")).toHaveText("₹520");
  await expect(bill.getByText(/^CN\//)).toBeVisible();
  await bill.getByRole("button", { name: "Close" }).click();

  await page.getByRole("link", { name: "Till" }).click();
  await page.getByRole("button", { name: "Shift report" }).click();
  const x = page.getByRole("dialog", { name: "Shift report so far" });
  // 1000 float + 1040 + 320 cash − 520 cash refund.
  await expect(x.getByTestId("cash-expected")).toHaveText("₹1,840");
  await expect(x.getByTestId("report-bills")).toHaveText("2");
  await x.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Close shift" }).click();
  const close = page.getByRole("dialog", { name: "Close shift" });
  await close.getByLabel("Cash counted (₹)").fill("1830");
  await close.getByRole("button", { name: "Close shift" }).click();
  const closed = page.getByRole("dialog", { name: "Shift closed" });
  await expect(closed.getByTestId("cash-variance")).toHaveText("₹10");
  await expect(closed.getByText("Short by")).toBeVisible();
  await closed.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("heading", { name: "Start your shift" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Day close" }).click();
  await expect(page.getByTestId("day-shifts")).toContainText("Front counter");
  await expect(page.getByTestId("day-shifts")).toContainText("Short ₹10");
  await expect(page.getByTestId("report-net")).toHaveText("₹1,040");
});
