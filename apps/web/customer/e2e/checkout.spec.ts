import { expect, test, type Page } from "@playwright/test";
import { apiCall, catalogue, createCustomer, ownerToken } from "./fixtures";

async function signIn(page: Page, c: { email: string; password: string }) {
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email").fill(c.email);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("guest cart carries over to sign-in; COD delivery order with coupon; staff delivers; invoice and reorder", async ({ page }) => {
  const { cakeSlug, samosaSlug } = catalogue();
  const c = await createCustomer();

  // Guest adds a cake (500 g + candles) and two samosa packs.
  await page.goto(`/p/${cakeSlug}`);
  await page.getByText("500 g").click();
  await page.getByRole("checkbox", { name: "Candles" }).check();
  await page.getByTestId("add-to-cart").click();
  await expect(page.getByTestId("added")).toBeVisible();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await page.goto(`/p/${samosaSlug}`);
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await page.getByTestId("add-to-cart").click();
  await expect(page.getByTestId("cart-count")).toHaveText("3");

  await page.getByTestId("cart-link").click();
  await expect(page.getByTestId("cart-line")).toHaveCount(2);
  await expect(page.getByTestId("cart-total")).toHaveText("₹699"); // 599 + 20 + 2 × 40
  await page.getByRole("button", { name: /More Punjabi Samosa/ }).click();
  await expect(page.getByTestId("cart-total")).toHaveText("₹739");

  // Coupon
  await page.getByLabel("Coupon code").fill("nope99");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("This coupon code isn't valid")).toBeVisible();
  await page.getByLabel("Coupon code").fill("e2e50");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByTestId("coupon")).toContainText("Coupon applied");
  await expect(page.getByTestId("cart-total")).toHaveText("₹689");

  // Sign in from the cart: the guest cart is merged into the account.
  await page.getByTestId("go-checkout").click();
  await expect(page).toHaveURL(/\/login\?next=(%2F|\/)checkout/);
  await signIn(page, c);
  await expect(page).toHaveURL(/\/checkout$/);

  // No address yet: add one (with GPS pin) and come straight back.
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 18.53, longitude: 73.86 });
  await page.getByRole("link", { name: "Add new address" }).click();
  await page.getByTestId("use-location").click();
  await expect(page.getByTestId("location-pinned")).toBeVisible();
  await page.getByLabel("Recipient name").fill("Riya Sharma");
  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByLabel("Flat, house no., building, street").fill("12 FC Road");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("PIN code").fill("411004");
  await page.getByLabel("State").selectOption("Maharashtra");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByTestId("checkout-address")).toHaveCount(1);

  // ₹739 − ₹50 coupon + ₹40 delivery
  await expect(page.getByTestId("checkout-total")).toHaveText("₹729");
  await expect(page.getByRole("radio", { name: /Pay online/ })).toBeDisabled(); // no Razorpay keys in this environment
  await page.getByLabel("Note for the store").fill("Please ring twice");
  await page.getByTestId("place-order").click();

  await expect(page).toHaveURL(/\/account\/orders\/[\w-]+\?placed=1/);
  await expect(page.getByTestId("order-placed")).toBeVisible();
  await expect(page.getByTestId("order-status")).toHaveText("Order placed");
  await expect(page.getByTestId("order-total")).toHaveText("₹729");
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
  const orderId = page.url().split("/orders/")[1]!.split("?")[0]!;

  // The store moves it along to delivered.
  const owner = await ownerToken();
  for (const status of ["CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED"]) {
    const o = await apiCall<{ data: { version: number } }>(`/admin/orders/${orderId}`, { token: owner });
    await apiCall(`/admin/orders/${orderId}/status`, { method: "PATCH", token: owner, body: { status, version: o.data.version, ...(status === "OUT_FOR_DELIVERY" ? { deliveryPartnerName: "Ravi" } : {}) } });
  }
  await page.reload();
  await expect(page.getByTestId("order-status")).toHaveText("Delivered");
  const download = page.waitForEvent("download");
  await page.getByTestId("download-invoice").click();
  expect((await download).suggestedFilename()).toMatch(/^invoice-.*\.pdf$/);

  await page.getByTestId("reorder").click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByTestId("cart-line")).toHaveCount(2);

  await page.goto("/account/orders");
  await page.getByRole("tab", { name: "Past orders" }).click();
  await expect(page.getByTestId("order-row")).toHaveCount(1);
});

test("pickup order is cancelled by the customer", async ({ page }) => {
  const { cakeSlug } = catalogue();
  const c = await createCustomer();
  await page.goto("/login");
  await signIn(page, c);
  await expect(page.getByTestId("account-link")).toBeVisible();
  await page.goto(`/p/${cakeSlug}`);
  await page.getByTestId("add-to-cart").click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await page.goto("/checkout");
  await page.getByRole("radio", { name: /Pickup/ }).click();
  await expect(page.getByTestId("checkout-total")).toHaveText("₹1,099");
  await page.getByTestId("place-order").click();
  await expect(page.getByTestId("order-placed")).toBeVisible();

  await page.getByTestId("cancel-order").click();
  await page.getByLabel("Why are you cancelling?").selectOption("Ordered by mistake");
  await page.getByTestId("confirm-cancel").click();
  await expect(page.getByTestId("order-status")).toHaveText("Cancelled");
  await expect(page.getByTestId("cancelled")).toContainText("Ordered by mistake");
  await expect(page.getByTestId("cancel-order")).toHaveCount(0);
});

test("checkout explains why an order can't be placed", async ({ page }) => {
  const { samosaSlug } = catalogue();
  const c = await createCustomer();
  await page.goto("/login");
  await signIn(page, c);
  await expect(page.getByTestId("account-link")).toBeVisible();
  await page.goto(`/p/${samosaSlug}`);
  await page.getByTestId("add-to-cart").click();
  await expect(page.getByTestId("cart-count")).toHaveText("1");
  await page.goto("/checkout");
  await page.getByRole("radio", { name: /Pickup/ }).click();
  await expect(page.getByTestId("checkout-problems")).toContainText("Minimum order is Rs.100.00");
  await expect(page.getByTestId("place-order")).toBeDisabled();
});
