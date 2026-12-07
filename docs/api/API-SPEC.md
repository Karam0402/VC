# REST API specification (v1)

Base URL: `https://api.<domain>/api/v1` (local: `http://localhost:4000/api/v1`). Every client (customer web, mobile app, admin/staff dashboard, POS, KDS) uses this one API.

This document is the contract for Phases 2 to 9. **Implemented so far:** Phase 2: §2 Auth (except POS PIN login), §3 `/me` profile and addresses, roles and permissions from §14, §18 health. Phase 3: §4 catalogue (except delivery slots/check and `/store`, which come with checkout in Phase 5), §8 admin catalogue (except coupons, Phase 5), and `POST /uploads/sign`. Phase 4: `/me` wishlist, recently viewed, loyalty, referral and push device tokens (see the Phase 4 report). From Phase 2 the API also serves a generated OpenAPI 3.1 document at `/api/docs` (Swagger UI) and `/api/docs-json`; that generated spec must match this one.

## 1. Conventions

### Authentication

* `Authorization: Bearer <access JWT>` (15 min). Claims: `sub` (user id), `typ` (CUSTOMER / STAFF / ADMIN), `sid` (session id), `br` (allowed branch ids). Permissions are resolved server-side from the user's roles and cached in Redis for 60 s, so permission changes apply quickly without re-login.
* Refresh: `POST /auth/refresh` with the refresh token (httpOnly `Secure` `SameSite=Strict` cookie on web; secure storage on mobile). Every refresh rotates the token.
* Branch context for staff: header `X-Branch-Id` (defaults to the user's home branch). Must be inside the user's allowed branches.

### Request and response format

* JSON, UTF-8, camelCase keys.
* **Money is a string** with two decimals: `"249.00"`. Quantities are strings with up to three decimals: `"1.500"`. Never floats.
* Timestamps are ISO 8601 UTC: `"2026-12-07T12:10:44.000Z"`. Dates are `"2026-12-25"`.
* Phone numbers are E.164: `"+919876543210"`.

Single resource:

```json
{ "data": { "id": "0193a7e4-...", "name": "Chocolate Truffle Cake" } }
```

Lists (offset pagination, `page` from 1, `pageSize` max 100):

```json
{ "data": [ ... ], "meta": { "page": 1, "pageSize": 20, "total": 134, "totalPages": 7 } }
```

Feeds that grow quickly (order board, notifications, stock card) also accept cursor pagination: `?cursor=<opaque>&limit=50` returning `meta.nextCursor`.

Filtering and sorting: `?q=cake&status=PLACED,ACCEPTED&from=2026-12-01&to=2026-12-07&sort=-createdAt`.

### Errors

```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 2 Chocolate Donut left",
    "details": [{ "path": "items[1].quantity", "message": "Max 2" }],
    "requestId": "req_01J..."
  }
}
```

| HTTP | When | Example codes |
|---|---|---|
| 400 | Validation failed | `VALIDATION_ERROR` |
| 401 | Missing or expired token | `UNAUTHENTICATED`, `TOKEN_EXPIRED` |
| 403 | Authenticated but not allowed | `FORBIDDEN`, `BRANCH_FORBIDDEN` |
| 404 | Not found (or not owned by caller) | `NOT_FOUND` |
| 409 | State conflict | `INVALID_STATUS_TRANSITION`, `VERSION_CONFLICT`, `DUPLICATE`, `SESSION_ALREADY_OPEN` |
| 422 | Business rule failed | `INSUFFICIENT_STOCK`, `COUPON_NOT_APPLICABLE`, `OUTSIDE_DELIVERY_RADIUS`, `SLOT_FULL`, `STORE_CLOSED`, `MIN_ORDER_NOT_MET`, `PAYMENT_VERIFICATION_FAILED` |
| 429 | Rate limited | `RATE_LIMITED` (with `Retry-After`) |
| 500 | Unexpected | `INTERNAL_ERROR` (details never leak internals) |

### Idempotency

`POST` endpoints that create money or stock effects **require** `Idempotency-Key: <uuid>`: `POST /orders`, `POST /payments/razorpay/verify`, `POST /pos/sales/:id/complete`, `POST /pos/sales/:id/cancel`, `POST /refunds`, `POST /inventory/adjustments`, `POST /purchases/grns/:id/post`, `POST /production/orders/:id/complete`. The response for a key is stored for 24 h; a replay returns the same status and body.

### Rate limits (per IP and per user)

| Bucket | Limit |
|---|---|
| `POST /auth/otp/request` | 3 per 15 min per phone, 10 per hour per IP |
| Other `/auth/*` | 10 per minute |
| Checkout and payment | 20 per minute |
| Everything else | 120 per minute (customer), 600 per minute (staff) |

### Access legend

`Public` no token · `Customer` any signed-in customer, own data only · `Staff:<permission>` staff/admin user holding that permission code (see `packages/shared-types/src/permissions.ts`) · `Webhook` verified by signature.

## 2. Auth (`/auth`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /auth/otp/request | Public | Send 6 digit OTP to phone `{ phone, purpose: LOGIN \| VERIFY_PHONE \| RESET_PASSWORD }` |
| POST | /auth/otp/verify | Public | Verify OTP; logs in or registers `{ phone, code, fullName?, referralCode? }` → tokens |
| POST | /auth/register | Public | Email registration `{ fullName, email, phone, password, referralCode? }` (phone verified via OTP before checkout) |
| POST | /auth/login | Public | Email + password → tokens |
| POST | /auth/google | Public | Google ID token (web, Android, iOS client ids accepted) → tokens |
| POST | /auth/refresh | Public (refresh token) | Rotate refresh token, new access token |
| POST | /auth/logout | Signed in | Revoke current session |
| POST | /auth/logout-all | Signed in | Revoke all sessions |
| POST | /auth/password/forgot | Public | `{ email }` → emailed reset link (always 202, never reveals whether the email exists) |
| POST | /auth/password/reset | Public | `{ token, newPassword }` or `{ phone, code, newPassword }` (RESET_PASSWORD OTP); signs out every device |
| POST | /auth/password/change | Signed in | `{ currentPassword, newPassword }` |
| POST | /auth/phone/verify | Signed in | Verify / change the account's mobile number with a `VERIFY_PHONE` OTP `{ phone, code }` |
| POST | /auth/staff/pin-login | Public (terminal) | POS quick switch `{ employeeCode, pin, terminalId }` (Phase 7) |
| GET | /auth/me | Signed in | Profile, roles, effective permissions, branches |

Token response:

```json
{ "data": { "accessToken": "eyJ...", "expiresIn": 900, "refreshToken": "(mobile only)", "user": { "id": "...", "type": "CUSTOMER", "fullName": "Asha" } } }
```

## 3. Customer account (`/me`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET / PATCH | /me | Customer | Profile (name, email, avatar, birthday, anniversary) |
| DELETE | /me | Customer | Delete my account. Body `{ "confirm": "DELETE" }`. Erases personal details, addresses, wishlist, push tokens and inbox, signs out everywhere; orders and invoices are kept without contact details (GST). 204. Staff get 403 `STAFF_ACCOUNT`. |
| GET / POST | /me/addresses | Customer | List / add address (validated against Google Places when coordinates given) |
| PATCH / DELETE | /me/addresses/:id | Customer | Update / soft delete |
| POST | /me/addresses/:id/default | Customer | Make default |
| GET | /me/wishlist | Customer | Wishlist products |
| PUT / DELETE | /me/wishlist/:productId | Customer | Add / remove |
| GET | /me/recently-viewed | Customer | Last 20 viewed products (Redis) |
| GET | /me/loyalty | Customer | Balance and transactions |
| GET | /me/referral | Customer | Referral code, share link, referred friends, earned points |
| GET | /me/notifications | Customer | Paginated; `PATCH /me/notifications/:id/read`, `POST /me/notifications/read-all` |
| POST / DELETE | /me/devices | Customer, Staff | Register / remove FCM token `{ token, platform }` |

## 4. Catalogue (public reads)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /home | Public | Home feed: banners, categories, featured, best sellers, popular, new arrivals, recommended, festival offers (cached) |
| GET | /categories | Public | Tree `?catalogType=BAKERY` |
| GET | /categories/:slug | Public | Category with subcategories and banner |
| GET | /products | Public | Search and filter `?q=&category=&catalogType=&diet=VEG&minPrice=&maxPrice=&sort=popular|price|-price|new|rating&available=true` |
| GET | /products/:slug | Public | Details: images, variants, add-ons, availability now, rating summary, prep time, cake options when `isCustomCake` |
| GET | /products/:id/reviews | Public | Approved reviews |
| POST | /products/:id/reviews | Customer | Review a delivered order line `{ orderItemId, rating, title?, comment?, imageUrls? }` |
| GET | /cake-options | Public | Flavours, weights, egg preference, shapes, designs with prices |
| GET | /delivery/slots | Public | Available slots `?date=2026-12-25&fulfillment=DELIVERY` with remaining capacity |
| POST | /delivery/check | Public | `{ latitude, longitude }` or `{ pincode }` → deliverable, distance, charge |
| GET | /store | Public | Business info, hours, holidays, open-now flag, contact and WhatsApp |
| GET | /offers | Public | Active public coupons |

## 5. Store, cart and checkout (`/store`, `/cart`, `/checkout`)

Built in Phase 5. Money in responses is a rupee string with two decimals (`"449.00"`); Razorpay amounts are paise integers.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /store | Public | Store name, branch address, open now, weekly hours, delivery radius and free-delivery threshold, pickup lead time, minimum order, loyalty point value, contact numbers |
| GET | /store/slots | Public | `?date=YYYY-MM-DD` (default: next 7 days). Each slot with `available` and `reason` (`FULL`, `TOO_SOON`, `CLOSED`) |
| GET | /cart | Public / Customer | Cart with live prices, `issues` (sold out, unavailable now, quantity limit…), coupon state and totals. Response carries `cartToken` for guests |
| POST | /cart/items | Public / Customer | `{ variantId, quantity, addons: [{ addonId, quantity }], cake?, notes? }`. Identical lines are merged; custom cakes never are |
| PATCH | /cart/items/:id | Public / Customer | `{ quantity }` |
| DELETE | /cart/items/:id | Public / Customer | Remove a line |
| DELETE | /cart | Public / Customer | Empty the cart and drop the coupon |
| PUT | /cart/coupon | Public / Customer | `{ code }`. 422 `COUPON_INVALID` with a reason; a valid code below its minimum is kept and explained ("Add items worth Rs.200.00 more…") |
| DELETE | /cart/coupon | Public / Customer | Remove the coupon |
| POST | /checkout/quote | Customer | `{ fulfillmentType, addressId?, scheduledDate?, slotId?, couponCode?, loyaltyPoints?, notes? }` → lines, `issues`, `blockers` (closed, out of range, minimum order, slot full…), `canPlaceOrder`, coupon, loyalty, payment options (`online`, `cod`, public `razorpayKeyId`), totals with CGST/SGST or IGST, delivery and slot charge, round-off |

Guests get a cart via the `X-Cart-Token` header (returned as `cartToken`); it merges into the customer's cart on the first signed-in request that sends it. Carts are per branch and stored on the server, so the website and the app share one cart.

`cake`:

```json
{
  "flavourId": "…", "weightId": "…", "eggPreferenceId": "…", "shapeId": "…", "designId": "…",
  "messageOnCake": "Happy Birthday Riya", "referenceImageUrl": "https://res.cloudinary.com/…",
  "instructions": "Pink and gold theme"
}
```

Price = flavour rate per kg (or the product's own per-kg price) × weight + each option's flat charge (`quoteCustomCake` in `@erp/shared-types`, the same function the builders use for the live estimate).

**Pricing order** (`priceOrder` in `@erp/shared-types`): line totals → coupon (allocated across eligible lines) → reward points (at most 50% of the order) → GST per line (prices include tax by default; intra-state CGST+SGST, otherwise IGST, by the delivery address's state) → delivery charge (distance slab, free above the threshold) + slot charge → round to the rupee.

## 6. Orders (`/orders`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /orders | Customer + `Idempotency-Key` (required) | `{ checkout: <quote input>, paymentMethod: "ONLINE" \| "COD" }`. Re-checks everything, then in one transaction: order + items, coupon use (conditional update, so a limited coupon can't be over-used), points redeemed, cart emptied. Returns `{ order, payment }`; `payment` is the Razorpay hand-off for ONLINE (`keyId`, `razorpayOrderId`, `amount` in paise) |
| GET | /orders | Customer | `?status=active\|past\|all&page=` own orders |
| GET | /orders/:id | Customer (own) | Detail with tracking steps and timestamps, totals, refunds, `canCancel`, `canPay`, invoice number |
| POST | /orders/:id/pay | Customer (own) | Razorpay hand-off for an unpaid order (reuses the open Razorpay order) |
| POST | /orders/:id/payments/verify | Customer (own) | `{ razorpayOrderId, razorpayPaymentId, razorpaySignature }`. HMAC checked with the key secret; idempotent |
| POST | /orders/:id/cancel | Customer (own) | `{ reason }`. Allowed while PENDING_PAYMENT, PLACED or CONFIRMED. Returns the coupon and points, refunds online payments in full |
| POST | /orders/:id/reorder | Customer (own) | Puts available items back in the cart at today's prices; returns `{ cart, skipped }` |
| GET | /orders/:id/invoice.pdf | Customer (own) | GST tax invoice PDF (after delivery / pickup) |
| GET | /me/notifications | Customer | In-app notifications with unread count; POST `/me/notifications/read` marks all read |

Unpaid online orders are cancelled after `PENDING_PAYMENT_TTL_MINUTES` (default 20) by a background job (Redis lock, so only one API instance runs it).

### Admin order management (`/admin/orders`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /admin/orders | Staff:orders.view | `?q=&status=&fulfillmentType=&paymentStatus=&date=&page=` (branch staff see their branch) |
| GET | /admin/orders/:id | Staff:orders.view | Full detail with `version`, payments, refunds, status history, customer |
| PATCH | /admin/orders/:id/status | Staff:orders.update_status (+ orders.cancel to cancel) | `{ status, version, note?, deliveryPartnerName?, deliveryPartnerPhone? }`. 409 `STALE_ORDER` on an old version, 409 `INVALID_TRANSITION` on a skipped step. DELIVERED records COD cash, issues the GST invoice, awards points and the referrer's bonus, and counts sales |
| POST | /admin/orders/:id/refunds | Staff:orders.refund | `{ amount, reason }`. Partial or full; Razorpay refund for online payments |
| GET | /admin/orders/:id/invoice.pdf | Staff:orders.view | Invoice PDF |
| GET/POST/PATCH/DELETE | /admin/coupons | Staff:coupons.manage | Coupons: fixed or percentage, cap, minimum order, product/category scope, first order only, total and per-customer limits, validity window |
| GET/PATCH | /admin/store | Staff:settings.view / settings.manage | Branch location, delivery on/off, radius, minimum order, free delivery above, pickup lead time |
| PUT | /admin/store/hours | Staff:settings.manage | Weekly opening hours |
| POST/DELETE | /admin/store/delivery-rules | Staff:settings.manage | Distance slabs `{ maxDistanceKm, charge, minOrderValue }` |
| POST/PATCH | /admin/store/slots | Staff:settings.manage | Delivery/pickup time slots with capacity and extra charge |

Planned for later phases: assign to staff, KOT print view, export (Phases 6 to 9).

## 7. Payments and refunds

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /payments/razorpay/webhook | Razorpay | Verified with `RAZORPAY_WEBHOOK_SECRET` over the raw body (`X-Razorpay-Signature`). Each event is stored once by `X-Razorpay-Event-Id`, so retries are harmless. Handles `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`. A payment that arrives after the order expired is refunded automatically |

Point the Razorpay dashboard webhook at `https://<api>/api/v1/payments/razorpay/webhook`.

## 8. Admin catalogue

| Method | Path | Access |
|---|---|---|
| GET / POST | /admin/categories | Staff:products.view / Staff:categories.manage |
| PATCH / DELETE | /admin/categories/:id | Staff:categories.manage (delete is soft; blocked if active products exist) |
| POST | /admin/categories/reorder | Staff:categories.manage `{ ids: [...] }` |
| GET / POST | /admin/products | Staff:products.view / Staff:products.create. The list adds `isActive`, `availableOnline`, `availableInPos` and filters by `status` (all/active/inactive) and `categoryId` |
| GET / PATCH / DELETE | /admin/products/:id | Staff:products.view / products.update / products.delete |
| POST | /admin/products/:id/toggle | Staff:products.update `{ isActive }` |
| POST / PATCH / DELETE | /admin/products/:id/variants[/:variantId] | Staff:products.update (price fields need products.price). Variant, add-on and image calls return only the changed row `{ id, ... }`; reload the product to see the whole thing |
| POST / PATCH / DELETE | /admin/products/:id/addons[/:addonId] | Staff:products.update |
| POST | /admin/products/:id/images | Staff:products.update (signed upload → register) |
| PATCH / DELETE | /admin/products/:id/images/:imageId | Staff:products.update (order, primary, delete) |
| PUT | /admin/products/:id/availability | Staff:products.update (per branch, day/time windows, sold-out-until) |
| GET / POST / PATCH / DELETE | /admin/cake-options[/:id] | Staff:cake_options.manage |
| GET / POST / PATCH / DELETE | /admin/banners[/:id] | Staff:banners.manage |
| GET / PATCH | /admin/reviews[/:id] | Staff:reviews.moderate (approve, reject, reply) |
| GET / POST / PATCH / DELETE | /admin/coupons[/:id] | Staff:coupons.manage (product and category scopes, limits, first-order) |
| GET | /admin/coupons/:id/usages | Staff:coupons.manage |

## 9. Dashboard and customers (admin)

| Method | Path | Access |
|---|---|---|
| GET | /admin/dashboard | Staff:dashboard.view (`?from=&to=` IST dates, default last 7 days). Totals and the previous period of the same length, daily series (IST, gaps filled), top products, splits by payment method / channel / fulfilment, live order counts, the queue of orders to handle. Online orders only until POS sales exist (Phase 7) |
| GET | /admin/customers | Staff:customers.view (`?q=` phone/name/email, `status`, `sort=recent\|spent\|orders`). Each row has orders, amount spent (placed and not cancelled, net of refunds), points, last order |
| GET | /admin/customers/:id | Staff:customers.view (profile, addresses, last 15 orders, stats, last 20 points entries, referrals) |
| POST | /admin/customers/:id/loyalty | Staff:customers.manage `{ points, note }`. Negative points never take the balance below zero (422 `LOYALTY_BALANCE`) |
| PATCH | /admin/customers/:id/status | Staff:customers.manage `{ status: ACTIVE\|BLOCKED, reason }`. Blocking ends every session at once |
| POST | /admin/customers | Staff:pos.access (quick create from POS: phone + name), Phase 7 |

## 10. POS (`/pos`)

All routes need a staff account with `pos.access`. "PIN" means the cashier either has the permission or sends `approverPin` from a manager who has it (5 wrong PINs lock approvals for 15 minutes, 429).

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /pos/bootstrap | pos.access | Tills (with who has them open), my open shift, `hasPin`, `can` flags, loyalty rates |
| GET | /pos/catalog | pos.access | Counter menu: products with `availableInPos`, sizes (SKU, barcode, price), add-ons, GST rate. Custom cakes excluded |
| PUT | /pos/my-pin | any staff | `{ pin, currentPassword }`; 4-6 digits, easy PINs refused; 204 |
| GET | /pos/customers?q= | pos.access | Find customers by phone (3+ digits) or name |
| POST | /pos/customers | pos.access | `{ phone, fullName }`; returns the existing customer when the phone is known (`meta.existing`) |
| POST | /pos/sessions | pos.access | Open `{ terminalId, openingCash }`; 409 `SESSION_OPEN` if the till or the cashier already has an open shift |
| GET | /pos/sessions/:id/report | own shift, or reports.view / pos.cash_movement | X report: totals, takings by method, cash expected |
| POST | /pos/sessions/:id/cash | pos.cash_movement | `{ type: PAY_IN\|PAY_OUT, amount, reason }`; 422 `NOT_ENOUGH_CASH` |
| POST | /pos/sessions/:id/close | pos.session_close | `{ countedCash, notes? }` → Z report with variance; 409 `HELD_BILLS` while bills are on hold |
| POST | /pos/quote | pos.access | Price a cart `{ items[{variantId, quantity, addons}], customerId?, couponCode?, loyaltyPoints?, manualDiscount?{type: AMOUNT\|PERCENT, value, reason} }` without saving |
| POST | /pos/sales | pos.access + `Idempotency-Key` | Cart + `sessionId` + either `payments[{method, amount, reference?}]` (complete) or `hold{label}`; `resumeHeldId` to finish or re-hold a held bill. 422 `PAYMENT_SHORT`, `PAYMENT_OVER`, `ITEM_UNAVAILABLE`, `COUPON_INVALID`; 403 `APPROVAL_REQUIRED` for a discount without pos.discount |
| GET | /pos/sales?sessionId=&status=&date=&q=&page= | pos.access | Bills of the branch (held, completed, refunded, cancelled) |
| GET | /pos/sales/:id | pos.access | Bill with items, payments, refunds |
| DELETE | /pos/sales/:id | pos.access | Discard a held bill |
| POST | /pos/sales/:id/cancel | pos.cancel_bill or PIN | `{ reason, approverPin? }`; only bills from the caller's open shift. Undoes cash, coupon use and points |
| POST | /pos/sales/:id/refunds | pos.refund or PIN | `{ items[{itemId, quantity}], method, reason, approverPin? }` → refund with credit note number; 422 `RETURN_TOO_MANY` |
| GET | /pos/sales/:id/receipt?width=58\|80&format=json\|escpos&reprint=1 | pos.access | Receipt text lines, or raw ESC/POS bytes (cut, drawer kick on cash bills unless reprint) |
| GET | /pos/reports/day?date= | pos.access + reports.view | Branch day close: totals, takings by method, refunds, cancelled, best sellers, every shift's cash count |
| GET/POST | /admin/branches/:id/terminals | settings.view / settings.manage | List and add tills `{ name, code, paperWidthMm: 58\|80 }` |
| PATCH | /admin/branches/:id/terminals/:terminalId | settings.manage | Rename, change paper width, switch on/off (409 `SHIFT_OPEN`) |

## 11. Kitchen Display (`/kds`)

Tickets are created automatically: one per station (food kitchen, bakery, drinks) for an online order once the store confirms it (`W<number>`), and for a counter bill when it is paid (`C<number>`). Items that are ready on the shelf (sizes that track stock) skip the kitchen. Cancelling the order or bill cancels its tickets.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /kds/tickets?station=FOOD_KITCHEN\|BAKERY\|BEVERAGE&view=active\|done | Staff:kitchen.view | Active: waiting, cooking and ready tickets, rush first then by due time; scheduled orders appear 2 hours before they are due (`meta.scheduledLater` counts the rest). Done: handed over or cancelled in the last 2 hours |
| POST | /kds/tickets/:id/start, /ready, /served, /recall | Staff:kitchen.update | Move a ticket on (409 `TICKET_STATE` if someone else already did). Starting an online order's ticket moves the order to "Being prepared"; when every station is ready the order becomes "Ready" |
| POST | /kds/items/:id/toggle | Staff:kitchen.update | Tick one dish off a long ticket |
| WS | namespace `/kds`, path `/api/v1/realtime`, room `branch:<id>` | Staff:kitchen.view | Handshake `auth: { token, branchId? }`. Server sends `ready`, or `denied` and disconnects. Event `tickets.changed { reason, at }`: screens refetch |

## 12. Inventory and purchasing (`/inventory`, `/purchases`)

Quantities are decimal strings in the item's unit; money is rupees with 2 decimals (costs 4). Every stock change goes through the ledger (`stock_movements`) inside the same transaction as the business action, locks the balance row, never goes below zero, and is idempotent per reference.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /inventory/items?kind=&low=true&q=&active= | Staff:inventory.view | On hand, usable (not expired or on hold), reorder level, average cost, value, near-expiry and expired amounts; `meta.lowCount`, `nearExpiryCount`, `stockValue` |
| GET | /inventory/items/:id | Staff:inventory.view | Item with open batches and the last 50 ledger lines |
| POST / PATCH | /inventory/items[/:id] | Staff:inventory.adjust | Raw materials and packaging (`kind`, `unit`, reorder level, perishable, shelf life, ingredient details). Finished goods are created from product sizes that track stock (409 `MANAGED_BY_PRODUCT` for their name/SKU/unit) |
| GET | /inventory/movements?itemId=&type=&from=&to= | Staff:inventory.view | Ledger across items |
| POST | /inventory/adjustments | Staff:inventory.adjust | `{ inventoryItemId, direction: IN\|OUT, quantity, reason, opening?, unitCost?, batch?: { expiresAt, manufacturedAt, batchNumber } }` |
| POST | /inventory/counts | Staff:inventory.adjust | `{ inventoryItemId, countedQuantity, reason }`: posts the difference |
| POST | /inventory/wastage | Staff:inventory.wastage | `{ inventoryItemId, quantity, reason, notes?, batchId? }`; costed at batch or average cost |
| GET | /inventory/expiring?withinHours=48 | Staff:inventory.view | Batches expiring soon or expired, with value |
| POST | /inventory/batches/:id/write-off | Staff:inventory.wastage | Expired or on-hold batch only (422 `NOT_EXPIRED`) |
| GET | /inventory/branches | Staff:inventory.view | Branch names for transfers |
| GET / POST | /inventory/transfers | Staff:inventory.view / inventory.transfer | `{ toBranchId, items: [{ inventoryItemId, quantity }] }` saved as a draft |
| POST | /inventory/transfers/:id/dispatch, /cancel | Staff:inventory.transfer | Dispatch takes stock out (oldest expiry first); cancelling an in-transit transfer puts it back |
| POST | /inventory/transfers/:id/receive | Staff:inventory.transfer, as the receiving branch (`X-Branch-Id`) | `{ items: [{ inventoryItemId, receivedQuantity }] }`; keeps the earliest expiry and the sending cost |
| GET / POST / PATCH | /purchases/suppliers[/:id] | Staff:purchases.view / suppliers.manage | Supplier with outstanding = opening balance + bills − payments; detail has bills and payments |
| GET / POST / PATCH | /purchases/orders[/:id] | Staff:purchases.view / purchases.manage | `PO/<branch>/<FY>/…`, lines with GST rate; edit while draft |
| POST | /purchases/orders/:id/send, /cancel | Staff:purchases.manage | |
| GET / POST | /purchases/receipts | Staff:purchases.view / purchases.manage | Goods received (`GRN/…`), optionally against a PO (never more than still to receive). Accepted quantity goes into stock as a batch with expiry and cost; updates average and last purchase price; PO becomes part or fully received |
| GET / POST | /purchases/invoices?status=OPEN | Staff:purchases.view / purchases.manage | Supplier bills; due date from payment terms; 409 `INVOICE_EXISTS`; `meta.outstanding` |
| GET / POST | /purchases/payments | Staff:purchases.view / suppliers.payments | `{ supplierId, amount, method, reference, paidAt, allocations? }`; without allocations it settles the oldest unpaid bills first |

## 13. Production (`/production`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /production/products?q= | Staff:production.view | Products and sizes with their active recipe, for pickers |
| GET | /production/recipes?productId=&all=true | Staff:production.view | Active recipes with cost per batch and per piece at current ingredient cost, and margin |
| GET | /production/recipes/:id | Staff:production.view | Recipe with all versions |
| POST | /production/recipes | Staff:recipes.manage | `{ productId, productVariantId?, name, yieldQuantity, yieldUnit, ingredients: [{ inventoryItemId, quantity, wastagePercent }] }`; saving again makes the next version and retires the old one |
| GET | /production/orders?date=&status=OPEN | Staff:production.view | Orders with what each needs from the stores against what is usable now (shortfalls flagged) |
| POST | /production/orders | Staff:production.manage | `PRD/…`, `{ scheduledDate, priority, items: [{ variantId, plannedQuantity, orderItemId? }] }`; locks the recipe version |
| POST | /production/orders/:id/start | Staff:production.record_usage or production.manage | |
| POST | /production/orders/:id/complete | Staff:production.record_usage or production.manage | `{ items: [{ itemId, producedQuantity, rejectedQuantity, usage?: [{ inventoryItemId, actualQuantity }] }] }`. One transaction: ingredients out (oldest expiry first; 422 `INSUFFICIENT_STOCK`), standard vs actual usage stored, good output into stock as a dated batch at real cost, rejects booked as wastage |
| POST | /production/orders/:id/quality-check | Staff:production.quality_check | `{ passed, notes }`: pass → ready for sale; fail → the batch is put on hold and written off |
| POST | /production/orders/:id/cancel | Staff:production.manage | |
| GET | /production/plan?date= | Staff:production.view | Customer bakery order lines due that day not yet planned, and shelf items below their reorder level with a suggested quantity |

## 14. Staff (`/staff`)

Staff routes act on the caller's branch (`X-Branch-Id`, else home branch). Dates are IST calendar days (`YYYY-MM-DD`), times `HH:mm` IST.

| Method | Path | Access |
|---|---|---|
| GET | /staff | Staff:staff.view `?q=&status=active\|inactive\|all&branchId=&page=&pageSize=`. `monthlySalary` is null unless the caller has staff.manage |
| GET | /staff/:id | Staff:staff.view |
| POST | /staff | Staff:staff.manage `{ fullName, email?, phone?, password, branchId, designation, joiningDate?, monthlySalary?, emergencyContact?, roles: [{ roleId, branchId? }] }`. Email or phone required. 409 `ACCOUNT_EXISTS`; only an owner can grant OWNER |
| PATCH | /staff/:id | Staff:staff.manage (only the fields sent change) |
| POST | /staff/:id/deactivate | Staff:staff.manage. Revokes every session. 409 `SELF`, `LAST_OWNER`, `SHIFT_OPEN` (till still open) |
| POST | /staff/:id/reactivate | Staff:staff.manage |
| POST | /staff/:id/password | Staff:staff.manage `{ password }` → 204, signs them out everywhere |
| PUT | /users/:id/roles | Staff:roles.manage `{ roles: [{ roleId, branchId? }] }` (only an owner can grant or remove OWNER; the last owner cannot be removed) |
| GET / POST / PATCH / DELETE | /roles[/:id] | Staff:roles.manage (custom roles) |
| PUT | /roles/:id/permissions | Staff:roles.manage |
| GET | /permissions | Staff:roles.manage |
| GET | /staff/shifts | Staff:staff.view `?from=&to=&staffId=` |
| POST | /staff/shifts | Staff:shifts.manage `{ staffIds[], dates[], name?, startTime, endTime, notes? }` (an end before the start runs overnight). 409 `SHIFT_CLASH` |
| PATCH / DELETE | /staff/shifts/:id | Staff:shifts.manage (`status: CANCELLED` to cancel) |
| POST | /staff/attendance/check-in, /staff/attendance/check-out | Any staff with a staff profile (self). 409 `ALREADY_CHECKED_IN`, `NOT_CHECKED_IN`; 403 `NO_STAFF_PROFILE`. Under 4 hours worked = `HALF_DAY`. Returns My day |
| GET | /staff/attendance | Staff:staff.view `?from=&to=&staffId=` → per person, per day: status, check-in/out, worked minutes, rostered shift, `late` (over 10 min after the shift start), missed shifts as `ABSENT`; plus a summary |
| PUT | /staff/attendance | Staff:attendance.manage `{ staffId, date, status, checkIn?, checkOut?, notes? }` (no future dates) |
| GET | /staff/tasks | Staff:tasks.manage `?status=OPEN\|TODO\|IN_PROGRESS\|DONE\|CANCELLED&assigneeId=&q=` |
| POST / PATCH | /staff/tasks[/:id] | Staff:tasks.manage `{ title, description?, assigneeId?, priority, dueAt? }`. The assignee gets an in-app `TASK_ASSIGNED` notification |
| POST | /staff/me/tasks/:id/status | Assignee `{ status: TODO\|IN_PROGRESS\|DONE }` → My day |
| GET | /staff/me/dashboard | Any staff: today, attendance, `canCheckIn`/`canCheckOut`, shifts for 7 days, tasks, `work` counts (production today, open kitchen tickets, open till) |

## 15. Reports (`/reports`)

`GET /reports` lists the reports the caller may open, with `meta.canExport`. `GET /reports/:key?from=&to=&groupBy=day|week|month&format=json|csv|xlsx|pdf` (at most 366 days). JSON returns one shape for every report: `{ key, title, from, to, groupBy, generatedAt, branch, summary: [{ label, value, type, hint? }], sections: [{ title, columns: [{ key, label, type }], rows, totals? }], notes }`, with `type` one of text, number, money (decimal string), percent, date. CSV/XLSX/PDF are downloads (`Content-Disposition: attachment`) and need reports.export. Reports cover the caller's branch.

Sales are online orders by `placed_at` (not cancelled) plus counter bills by `completed_at` (completed or refunded). Refunds count on the day they were made, against sales that still stand. Cost of goods: stock-tracked items at the batch cost on their sale movements (net of returns), made-to-order items at the variant's cost price.

| Key | Access |
|---|---|
| sales | Staff:reports.view (gross, discounts, GST, refunds, net by period) |
| channels | Staff:reports.view (channel and fulfilment) |
| products | Staff:reports.view (qty, sales before/after GST, cost, margin) |
| categories | Staff:reports.view (food vs bakery, each category) |
| payments | Staff:reports.view (online + counter by method, less refunds) |
| customers | Staff:reports.view (new, active, repeat, walk-in, top 25) |
| staff | Staff:reports.view (attendance, hours, counter bills, batches, tasks) |
| wastage | Staff:reports.view (by reason, by item, at cost) |
| inventory | Staff:reports.view (stock value now, at average cost) |
| tax | Staff:reports.financial (output GST by rate, HSN summary, credit notes, input GST) |
| purchases | Staff:reports.financial (by supplier: billed, paid, owed) |
| expenses | Staff:reports.financial (by category and period) |
| profit-loss | Staff:reports.financial (net sales → COGS → gross profit → wastage, expenses → net profit) |

The overview dashboard stays at `GET /admin/dashboard` (section 9).

## 16. Expenses, notifications, settings, audit

| Method | Path | Access |
|---|---|---|
| GET | /expenses | Staff:expenses.manage `?from=&to=&categoryId=&q=` (`meta.total` = amount + GST of all matches) |
| POST / PATCH / DELETE | /expenses[/:id] | Staff:expenses.manage `{ categoryId, amount, taxAmount, expenseDate, method, paidTo?, reference?, notes?, receiptUrl? }` (no future dates; delete is soft) |
| GET / POST | /expense-categories | Staff:expenses.manage (409 `CATEGORY_EXISTS`) |
| GET | /me/notifications | Signed-in user's in-app inbox (`meta.unread`) |
| POST | /me/notifications/read, /me/notifications/:id/read | Mark all / one read |
| GET / PUT | /notifications/settings | Staff:notifications.manage `{ lowStock, expiry, production, dailySummary, emailTo[] }` (+ `pushEnabled`), stored in `business_settings.notification_config.alerts` |
| POST | /notifications/alerts/run | Staff:notifications.manage (run the alert checks now; they also run every 5 minutes when `JOBS_ENABLED`) |
| GET | /notifications/audience/:audience | Staff:notifications.manage → `{ customers, withApp }` for ALL_CUSTOMERS, ORDERED_LAST_30_DAYS, NOT_ORDERED_60_DAYS, BIRTHDAY_THIS_MONTH (only customers with `promoOptIn`) |
| POST | /notifications/broadcast | Staff:notifications.manage `{ title, body, audience, channels: [IN_APP, PUSH], link? }`. 422 `PUSH_NOT_CONFIGURED`, `NO_RECIPIENTS` |
| GET | /notifications/broadcasts | Staff:notifications.manage (history with delivered and read counts) |
| GET / PATCH | /admin/settings | Staff:settings.view / settings.manage (name, legal name, GSTIN, PAN, FSSAI, contacts, prices include tax, loyalty rates, referral bonus, COD/online on-off, invoice footer and terms) |
| GET | /admin/branches | Staff:settings.view (`meta.states` lists the 36 states/UTs; `needsSetup` is true while the state is a placeholder) |
| PATCH | /admin/branches/:id | Staff:settings.manage (address, state, PIN, phone, GSTIN). The state sets the GST state code; the GSTIN's first two digits must match it |
| GET / POST / DELETE | /admin/branches/:id/holidays[/:holidayId] | Staff:settings.view / settings.manage (upcoming holidays; optional pre-orders) |
| GET / PATCH, PUT hours, POST/DELETE delivery-rules, POST/PATCH slots | /admin/store… | Staff:settings.view / settings.manage (see section 5) |
| GET | /admin/tax-rates | Staff:products.view (for the product form) |
| GET / PATCH | /settings/invoice, /settings/notifications, /settings/payments | Staff:settings.manage (payment settings never return secrets) |
| GET / POST | /settings/pos-terminals | Staff:settings.manage |
| GET | /audit-logs | Staff:audit_logs.view (`?entityType=&entityId=&actorId=&from=&to=`) |
| POST | /uploads/sign | Staff (any upload permission of the target resource) |

## 17. Real-time events (Socket.IO, namespace per audience)

| Namespace / room | Event | Payload |
|---|---|---|
| `/customer` room `order:<id>` | `order.status` | `{ orderId, status, at, etaMinutes? }` |
| `/staff` room `branch:<id>:orders` | `order.created`, `order.updated` | order summary |
| `/kds` (path `/api/v1/realtime`) room `branch:<id>` | `tickets.changed` | `{ reason, at }`; screens refetch their station |
| `/staff` room `user:<id>` | `notification` | notification |

Sockets authenticate with the access token in the handshake (`auth.token`) and are re-authorised on token refresh.

## 18. Health and operations

| Method | Path | Access |
|---|---|---|
| GET | /health/live | Public (process up) |
| GET | /health/ready | Public (DB + Redis reachable) |
| GET | /metrics | Internal network only (Prometheus) |
