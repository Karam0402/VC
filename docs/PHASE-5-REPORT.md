# Phase 5 report: cart, checkout, payments and orders

Customers can now order on the website and in the app: add to cart (including custom cakes), apply a coupon, use reward points, choose delivery or pickup, now or in a time slot, and pay online with Razorpay or cash on delivery. Orders can be tracked, paid later, cancelled (with automatic refund), re-ordered, and the GST invoice downloaded once delivered. Staff move orders through the kitchen and delivery steps with the API (their screens are Phase 6).

## Completed

### Pricing (`packages/shared-types`)

One pricing function (`priceOrder`) is used for the cart, the checkout summary and the order itself, so the customer always pays what they were shown. All amounts are whole paise; nothing uses floating-point rupees.

1. Line totals (variant price + add-ons, or the custom cake price).
2. Coupon: fixed or percentage, with cap, minimum order, and product/category scope. The discount is split across lines in proportion (largest remainder), so GST is worked out on the discounted amount of each line.
3. Reward points: at most 50% of the order, never more than the balance.
4. GST per line from the product's tax rate. Prices include tax by default (a business setting). Same state as the branch: CGST + SGST; another state: IGST, decided by the delivery address. All 36 states and union territories with their GST codes are built in.
5. Delivery charge by distance slab, free above a threshold, refused outside the radius. Slot surcharge.
6. Round to the nearest rupee, with the round-off shown.

### API (`apps/api`)

| Area | What it does |
|---|---|
| Store | Opening hours, holidays, time slots with capacity, delivery radius and slabs, minimum order, pickup lead time. Distance from Google Distance Matrix when `GOOGLE_MAPS_SERVER_KEY` is set, otherwise straight-line distance × 1.3 |
| Cart | Stored on the server: same cart on the website and the app. Guests get a cart token; it merges into their account when they sign in. Checks every line on every read (sold out, outside hours, add-on limits, quantity limit, unpriced cake flavour) |
| Checkout quote | Everything that would stop the order is listed in plain words ("Minimum order is Rs.100.00", "That time slot is full", "Some items need 24 hours notice") |
| Place order | Needs an `Idempotency-Key`: a double tap or a retry on a bad network never creates two orders. Coupon use and points are taken in the same transaction with conditional updates, so a coupon limited to one use can't be used twice even by two customers at the same moment |
| Razorpay | Server creates the Razorpay order; the app or site opens Razorpay Checkout with the public key only. The payment signature is checked on the server with the secret. Webhook verified on the raw body and stored once per event. If Razorpay can't be reached, the order is cancelled and the coupon and points are released at once |
| Order lifecycle | Placed → confirmed → accepted → preparing → ready → out for delivery → delivered (pickup skips "out for delivery"). Every change checks the allowed steps and the version the staff member was looking at (no lost updates when two people tap at once). Full status history |
| On delivery | Cash recorded for COD, GST invoice issued with a gap-free number (`INV/MAIN/2026-27/000001`), points earned, referral bonus to the friend who referred them (first order only), products' sold counts updated |
| Cancel and refund | Customers can cancel until the kitchen accepts. Coupon use and points are returned; online payments are refunded in full through Razorpay. Staff can refund part of a payment. A payment that arrives after the order expired is refunded automatically |
| Expiry job | Unpaid online orders are cancelled after 20 minutes (setting), with a Redis lock so only one server runs it |
| Invoice PDF | A4 tax invoice: seller GSTIN and address, place of supply, HSN, rate, taxable value, CGST/SGST/IGST per line, totals |
| Notifications | Every status change writes an in-app notification; push (Firebase) and WhatsApp messages are sent when those are configured |
| Admin endpoints | Orders list/detail/status/refund/invoice, coupons, store settings, hours, delivery slabs, slots (used by the Phase 6 dashboard) |

### Website (`apps/web/customer`)

* **Add to cart** on product pages and in the cake builder; cart count in the header.
* **Cart**: change quantity, remove, coupon with clear messages, items that can't be ordered are flagged.
* **Checkout**: delivery or pickup, saved addresses (add one without losing your place), now or a scheduled slot, reward points, a note for the store, Razorpay (UPI, cards, net banking, wallets) or cash on delivery, live totals with GST split.
* **Orders**: ongoing and past orders, live tracking timeline (refreshes every 20 seconds), pay now for unpaid orders, cancel with a reason, invoice download, order again.
* **Use my current location** on the address form pins the GPS position, so delivery distance and charge are exact.

### App (`apps/mobile/customer-app`)

* New **Cart** tab with a count badge (Wishlist moved under Account).
* Add to cart on product pages and the cake builder.
* Checkout, the same as the website.
* **Payment**: Razorpay Checkout runs in a secure in-app web view. This works in Expo Go and store builds without the native Razorpay SDK; UPI apps (GPay, PhonePe, Paytm, BHIM) open directly.
* My orders, order detail with tracking, pay now, cancel, order again, **share/save the invoice PDF**.
* Address form: **use my current location** (also fills city, state and PIN code).
* Tapping an order notification opens that order.

## Tests run

| Suite | Result |
|---|---|
| API end-to-end: 22 new (guest cart and merge, quantity limits, custom cake price, coupons, pickup/delivery quotes with GST split and slabs, IGST for another state, minimum order, points cap, COD order with coupon and points, idempotent replay, two customers racing for the last coupon use, same key sent twice at once, Razorpay bad/good signature, verify twice, signed/forged/duplicate webhooks, cancel with full refund and coupon/points returned, payment after expiry refunded, Razorpay down, staff flow to delivered with stale version and skipped step refused, cash recorded, invoice PDF, points and referral bonus, cashier permissions, partial refund, slot capacity, reorder, store info) + 93 earlier | 115 / 115 pass |
| Pricing engine: 12 new | 38 / 38 pass (shared rules) |
| API client: 2 new (guest cart token kept and dropped after merge, idempotency key sent) | 7 / 7 pass |
| Website in a real browser (Playwright, real API, fresh database, production build): guest adds cake with candles and samosas → quantity change → bad then good coupon → sign in from cart (cart merged) → add an address with GPS pin → checkout total with coupon and delivery → COD order → staff delivers → invoice download → order again → past orders; pickup order cancelled by the customer; minimum-order message | 12 / 12 pass (3 new) |
| Mobile app: 2 new (Razorpay page carries only public values; a hostile name can't break out of the script) | 4 / 4 pass; type check pass; Android and iOS bundles build |
| Type check: API, website, app, shared packages | Pass |

## Errors found and fixed

* A coupon message read "Add items worth 200.00 more"; it now says "Rs.200.00".
* The checkout summary showed a coupon saved on the cart without its code; it now shows the code and whether it applied.
* A document numbering test assumed it issued the first invoice of the year; now that orders issue invoices too, it checks consecutive numbers instead.

## Pending (needs you)

* **Razorpay keys.** Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` (test mode is fine) and point the webhook at `/api/v1/payments/razorpay/webhook`. Until then "Pay online" is shown as unavailable and cash on delivery works. Online payment has been tested against a stand-in for Razorpay with the real signature checks; a run in Razorpay test mode is still needed.
* **Google Maps server key** (`GOOGLE_MAPS_SERVER_KEY`) for road distance. Without it, distance is estimated (straight line × 1.3).
* **Firebase and WhatsApp** for push and WhatsApp order updates (in-app notifications already work). WhatsApp needs an approved template named `order_update` with the order number and status.
* **Store details on invoices.** The seeded branch has placeholder state "Update state" (code 00), so every order is currently billed as IGST. Branch details (state, GSTIN, address, FSSAI) get an edit screen in the Phase 6 dashboard; until then they can be set in the database.
* **Accountant to confirm:** whether delivery charges should carry GST (currently not taxed), and that products without a tax rate are 0% GST.

## Pending (later phases)

* Staff screens for orders, coupons and store settings: Phase 6 admin dashboard.
* Live tracking over sockets (the pages refresh every 20 seconds for now), rider assignment: Phase 8/9.
* Store payment option on the counter and cash refunds through POS: Phase 7.

## Run it

```bash
pnpm install
pnpm infra:up
pnpm --filter @erp/database db:deploy           # no new migration in this phase: the Phase 1 schema already covers ordering
pnpm --filter @erp/api dev
pnpm --filter @erp/web-customer dev
pnpm --filter @erp/mobile-customer start
```

Before the first order, set the store up (owner token): `PATCH /admin/store` with the branch's latitude/longitude and delivery settings, `PUT /admin/store/hours`, `POST /admin/store/delivery-rules`. Tests: `pnpm --filter @erp/api test`, `pnpm --filter @erp/web-customer test:e2e`.
