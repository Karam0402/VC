# Phase 4 report: customer website and mobile app

Both customer apps run on the real API from Phases 2 and 3. Nothing in them is hard-coded: every category, product, price, banner, offer and cake option comes from the database through the API. Ordering itself (cart, checkout, payment) is Phase 5, so the **Add to cart** buttons are present but switched off until then.

## Completed

### API additions (`apps/api`)

| Endpoint | What it does |
|---|---|
| `GET /me/wishlist`, `PUT /me/wishlist/:productId`, `DELETE /me/wishlist/:productId` | Saved products (customers only, max 200, hidden products drop out) |
| `GET /me/recently-viewed`, `DELETE /me/recently-viewed` | Last 20 products a signed-in customer opened, newest first, kept 90 days in Redis |
| `GET /me/loyalty` | Points balance and paginated history |
| `GET /me/referral` | Referral code, bonus points, friends who joined and whether they ordered |
| `POST /me/devices`, `DELETE /me/devices/:token` | Register or remove a phone's push token (FCM/APNs); a token moves to whoever signed in last on that phone |

Opening a product page while signed in as a customer records it in "recently viewed".

### Shared packages

* **`packages/api-client`** (new): one typed client used by the website, the app and (from Phase 6) the admin dashboard.
  * Sign-in on the website keeps the refresh token in an httpOnly cookie; the app keeps it in the phone's secure storage (Keychain / Android Keystore), never in plain storage.
  * Expired access tokens are refreshed automatically. Several requests failing at once share one refresh, so token-reuse detection is never tripped by accident.
  * Image uploads go straight from the device to Cloudinary using a signature from the API.
  * Indian formatting: `₹1,49,999`, `+91 98765 43210`, veg/egg/non-veg labels, "sold out, back at 6:00 pm" messages in IST.
* **`packages/shared-types`**: custom cake pricing (`quoteCustomCake`). Rate per kg (from the flavour, or the cake product's own price) × weight, plus the flat charge of each chosen option. The Phase 5 checkout will charge with the same function, so the price a customer sees in the builder is the price they pay.

### Customer website (`apps/web/customer`, Next.js 16)

| Page | Notes |
|---|---|
| Home | Banners, bakery and kitchen categories, offers, featured / best sellers / recommended / top rated / new arrivals rails |
| Bakery and Kitchen menus, category pages | Sub-category chips, veg/egg/non-veg/vegan filters, price bands, sorting, pagination |
| Search | Typo-tolerant search from Phase 3 |
| Product page | Photo gallery, size and add-on selection with a live total, diet mark, prep time, availability, reviews with rating breakdown, wishlist heart |
| Design your cake | Flavour, weight, egg/eggless, shape, design, message (80 characters), reference photo upload, baker's notes, live price breakdown |
| Sign in | Mobile OTP (with resend timer, name and referral code for new customers), email and password, Google (shows once a Google client ID is set) |
| Register, forgot password, reset password | |
| Account | Profile (name, email, birthday, anniversary), saved addresses (all Indian states and union territories, PIN code and mobile validation, default address), wishlist, recently viewed, reward points and history, referral code with share link, change or set password, sign out of all devices |

Also: SEO titles and descriptions per product and category, product structured data for Google, `sitemap.xml` and `robots.txt`, security headers, a 404 page, phone-first layout. The browser only talks to its own site (`/api/v1` is forwarded to the API), so no API address or secret is exposed and the sign-in cookie stays first-party.

### Customer app (`apps/mobile/customer-app`, Expo SDK 58 for Android and iOS)

Tabs: **Home**, **Menu** (bakery/kitchen switch, category chips, filters, endless scroll), **Custom cake**, **Wishlist**, **Account**. Plus search, category, product, sign-in (OTP or email), profile, addresses (add, edit, default, delete), rewards and referral sharing. Pull to refresh on home and wishlist. Push registration runs after sign-in and is removed on sign-out so the next person on the phone doesn't get the previous account's notifications.

## Tests run

| Suite | Result |
|---|---|
| API end-to-end: 5 new (wishlist, recently viewed, loyalty and referral, push tokens) + 88 earlier | 93 / 93 pass |
| API client: token refresh on web and native, single refresh for parallel requests, session expiry, error mapping, rupee formatting | 5 / 5 pass |
| Shared rules: 2 new cake pricing tests + 24 earlier | 26 / 26 pass |
| Website in a real browser (Playwright): real API, fresh database, production build. Home, menu filters, search, product total with add-ons, 404, cake builder pricing, OTP sign-up with a wrong then right code, session survives reload, sign-out, email sign-in, address validation and default switching, wishlist, recently viewed, referral code, phone layout | 9 / 9 pass |
| Mobile app: form helpers; type check; Android and iOS bundles compiled with `expo export` | 2 / 2 pass, type check pass, both bundles build |
| Database 21, validation 12 | Pass |
| Type check across all 9 packages | Pass |

CI now also runs the browser tests and the Android/iOS bundle check on every pull request.

## Errors found and fixed

* The OTP screen sometimes sent a brand-new customer to the home page instead of the "tell us your name" step: two redirects raced after sign-in. The sign-in form now owns the redirect while it is finishing.
* Tapping the wishlist heart in the first moment after a page load sent signed-in customers to the sign-in page. The heart now waits until the session is known.
* The website cached the catalogue for 60 seconds, which is right for customers but made tests see stale data. The cache time is now a setting (`CATALOG_REVALIDATE_SECONDS`), 0 in tests.
* Tailwind 4 rejected the shared button styles written the Tailwind 3 way; rewritten as Tailwind 4 utilities.
* The dev database was one migration behind (Phase 3), which made the home feed fail; applied.

## Pending

* **Ordering.** Cart, checkout, Razorpay and order tracking are Phase 5; Add to cart is switched off until then.
* **Push notifications need Firebase.** The app registers tokens and the API stores them, but a real token only exists in a build that includes your Firebase `google-services.json` (Android) and APNs key (iOS). Sending notifications is Phase 5/9.
* **App store builds.** Building installable Android/iOS apps with EAS needs an Expo account and, for iOS, the Apple Developer account. The JavaScript for both platforms compiles; it has not been run on a physical phone or emulator here (none available in this environment).
* **Google sign-in button** appears once `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (web) is set; the app's Google sign-in needs the Android/iOS OAuth client IDs and comes with the EAS build.
* **Photo uploads** need `CLOUDINARY_URL` on the API (unchanged from Phase 3).
* **Lighthouse score** (roadmap target 90+ on mobile) has not been measured yet; it will be measured with real product photos in the Phase 10 testing pass.
* **Delivery-area check on addresses** (Google Maps) comes with checkout in Phase 5.

## Run it

```bash
pnpm install
pnpm infra:up                                  # Postgres + Redis
pnpm --filter @erp/api dev                     # API on :4000
pnpm --filter @erp/web-customer dev            # website on http://localhost:3000
pnpm --filter @erp/mobile-customer start       # app: press a for Android emulator, i for iOS simulator, or scan with Expo Go
```

The app reaches the API at `EXPO_PUBLIC_API_URL` (default `http://10.0.2.2:4000/api/v1`, which is your computer as seen from the Android emulator; use your computer's LAN address for a real phone).

Browser tests: `pnpm --filter @erp/api build && pnpm --filter @erp/web-customer test:e2e` (they reset their own `food_bakery_erp_e2e` database and Redis database 13).
