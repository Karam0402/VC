import { expect, test } from "@playwright/test";
import { apiCall, catalogue, createCustomer, otpFor, randomPhone } from "./fixtures";

test("new customer signs up with mobile OTP, sets a name and signs out", async ({ page }) => {
  const phone = randomPhone();
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await expect(page.getByText(/Enter the 6-digit code/)).toBeVisible();
  await page.getByLabel("OTP").fill("111111");
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page.getByRole("alert")).toBeVisible(); // wrong code

  await page.getByLabel("OTP").fill(await otpFor(phone));
  await page.getByRole("button", { name: "Verify and continue" }).click();
  await expect(page).toHaveURL(/\/account\?welcome=1/);
  await expect(page.getByText("Welcome! Tell us your name")).toBeVisible();
  await page.getByLabel("Full name").fill("Arjun Mehta");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByTestId("account-link")).toContainText("Arjun");

  // The session survives a reload (refresh cookie → new access token).
  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Arjun Mehta");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login\?next=%2Faccount/);
});

test("email sign-in, addresses with validation, default switching", async ({ page }) => {
  const c = await createCustomer();
  await page.goto("/account/addresses");
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email").fill(c.email);
  await page.getByLabel("Password").fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account\/addresses$/);

  await page.getByRole("button", { name: "Add address" }).click();
  await page.getByLabel("Recipient name").fill("Riya Sharma");
  await page.getByLabel("Mobile number").fill("12345");
  await page.getByLabel("PIN code").fill("12");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByText("Enter a valid 6-digit PIN code").or(page.locator("#pincode-err"))).toBeVisible();
  await expect(page.locator("#aphone-err")).toBeVisible();

  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByLabel("Flat, house no., building, street").fill("Flat 4B, Sunrise Apartments, MG Road");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("PIN code").fill("411001");
  await page.getByLabel("State").selectOption("Maharashtra");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByTestId("address")).toHaveCount(1);
  await expect(page.getByTestId("address")).toContainText("Default");

  await page.getByRole("button", { name: "Add address" }).click();
  await page.getByText("Work", { exact: true }).click();
  await page.getByLabel("Recipient name").fill("Riya Sharma");
  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByLabel("Flat, house no., building, street").fill("Office 12, Tech Park");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("PIN code").fill("411014");
  await page.getByLabel("State").selectOption("Maharashtra");
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByTestId("address")).toHaveCount(2);
  await page.getByTestId("address").filter({ hasText: "Office 12" }).getByRole("button", { name: "Set as default" }).click();
  await expect(page.getByTestId("address").filter({ hasText: "Office 12" })).toContainText("Default");
  await page.getByTestId("address").filter({ hasText: "Sunrise" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("address")).toHaveCount(1);
});

test("wishlist, recently viewed and referral code", async ({ page }) => {
  const c = await createCustomer();
  await page.goto("/login");
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email").fill(c.email);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("account-link")).toBeVisible();

  await page.goto(`/p/${catalogue().cakeSlug}`);
  await expect(page.getByTestId("account-link")).toBeVisible();
  const heart = page.getByRole("button", { name: "Save Chocolate Truffle Cake to wishlist" });
  await heart.click();
  await expect(page.getByRole("button", { name: "Remove Chocolate Truffle Cake from wishlist" })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/account/wishlist");
  await expect(page.getByTestId("product-card")).toHaveCount(1);
  await expect(page.getByTestId("product-card")).toContainText("Chocolate Truffle Cake");

  await page.goto("/account");
  // Offers switch: on by default, turned off and still off after a reload.
  const offers = page.getByRole("switch", { name: "Offers and new arrivals" });
  await expect(offers).toHaveAttribute("aria-checked", "true");
  await offers.click();
  await expect(offers).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(page.getByRole("switch", { name: "Offers and new arrivals" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("heading", { name: "Recently viewed" })).toBeVisible();
  await expect(page.getByTestId("product-card").first()).toContainText("Chocolate Truffle Cake");

  await page.goto("/account/rewards");
  await expect(page.getByTestId("balance")).toHaveText("0");
  const code = (await page.getByTestId("referral-code").textContent())!.trim();
  const me = await apiCall<{ data: { accessToken: string } }>("/auth/login", { body: { email: c.email, password: c.password } });
  const profile = await apiCall<{ data: { referralCode: string } }>("/me", { token: me.data.accessToken });
  expect(code).toBe(profile.data.referralCode);
});

test("customer deletes their account and can't sign in with it again", async ({ page }) => {
  const c = await createCustomer();
  await page.goto("/login");
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email").fill(c.email);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("account-link")).toBeVisible();

  await page.goto("/account/security");
  await page.getByRole("button", { name: "Delete my account…" }).click();
  const confirm = page.getByRole("button", { name: "Delete my account", exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await confirm.click();
  await expect(page).toHaveURL(/\/\?deleted=1/);
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.goto("/login");
  await page.getByRole("tab", { name: "Email" }).click();
  await page.getByLabel("Email").fill(c.email);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
});
