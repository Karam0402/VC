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

## 5. Cart and checkout (`/cart`, `/checkout`)

Guests get a cart via `X-Cart-Token`; it merges into the user cart on login.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /cart | Public / Customer | Cart with live prices and availability warnings |
| POST | /cart/items | Public / Customer | `{ productVariantId, quantity, addons: [{ addonId, quantity }], cakeCustomization?, notes? }` |
| PATCH | /cart/items/:id | Public / Customer | Change quantity / add-ons / notes |
| DELETE | /cart/items/:id | Public / Customer | Remove |
| POST | /cart/coupon | Customer | Apply `{ code }`; DELETE to remove |
| POST | /uploads/cake-reference | Customer | Signed upload params for a reference image (jpeg/png/webp ≤ 5 MB) |
| POST | /checkout/quote | Customer | `{ fulfillmentType, addressId?, scheduledFor?, deliverySlotId?, couponCode?, redeemPoints? }` → server-computed line totals, discount, CGST/SGST/IGST, delivery, packaging, customization, round-off, grand total, warnings |

`cakeCustomization`:

```json
{
  "flavourOptionId": "…", "weightOptionId": "…", "eggPreference": "EGGLESS",
  "shapeOptionId": "…", "designOptionId": "…",
  "messageOnCake": "Happy Birthday Riya", "referenceImageUrl": "https://res.cloudinary.com/…",
  "instructions": "Pink and gold theme"
}
```

## 6. Orders (`/orders`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /orders | Customer + Idempotency-Key | Place order from cart with the quote inputs and `paymentMethod` (`RAZORPAY` or `CASH_ON_DELIVERY` or `STORE`). Returns order; for Razorpay also `{ razorpayOrderId, amountPaise, keyId }` |
| GET | /orders | Customer | Own order history |
| GET | /orders/:id | Customer (own) | Detail with status timeline |
| POST | /orders/:id/cancel | Customer (own) | Allowed until CONFIRMED (see state machine) |
| POST | /orders/:id/reorder | Customer (own) | Copy available lines into cart |
| GET | /orders/:id/invoice | Customer (own) | PDF invoice (signed URL) |
| GET | /orders/:id/track | Customer (own) | Status + ETA; live updates on socket room `order:<id>` |

### Admin order management (`/admin/orders`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /admin/orders | Staff:orders.view | Search and filter `?q=&status=&from=&to=&fulfillment=&channel=&paymentStatus=` |
| GET | /admin/orders/:id | Staff:orders.view | Full detail with customer, payments, refunds, history |
| POST | /admin/orders/:id/status | Staff:orders.update_status | `{ toStatus, note?, version }` (409 on stale version or invalid transition) |
| POST | /admin/orders/:id/accept | Staff:orders.update_status | Shortcut to ACCEPTED with optional prep ETA |
| POST | /admin/orders/:id/reject | Staff:orders.cancel | Cancel with reason; triggers refund for paid orders |
| POST | /admin/orders/:id/assign | Staff:orders.assign | `{ staffId }` |
| POST | /admin/orders/:id/delivery | Staff:orders.update_status | Delivery partner name/phone |
| POST | /admin/orders/:id/cod-collected | Staff:orders.update_status | Record COD cash |
| GET | /admin/orders/:id/kot | Staff:kitchen.view | Kitchen order ticket (print view) |
| POST | /admin/orders/:id/invoice | Staff:orders.view | Generate / regenerate invoice PDF |
| GET | /admin/orders/export | Staff:reports.export | CSV / XLSX |

## 7. Payments and refunds

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /payments/razorpay/verify | Customer + Idempotency-Key | `{ orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature }` → order PLACED |
| POST | /payments/razorpay/retry | Customer | New Razorpay order for a PENDING_PAYMENT order |
| POST | /webhooks/razorpay | Webhook | `X-Razorpay-Signature` HMAC; events `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` |
| POST | /admin/refunds | Staff:orders.refund + Idempotency-Key | `{ orderId | posSaleId, amount, reason, restock }` |
| GET | /admin/refunds | Staff:orders.refund | List / filter |
| POST | /admin/refunds/:id/approve | Staff:orders.refund | Approve and execute (Razorpay refund or cash) |

## 8. Admin catalogue

| Method | Path | Access |
|---|---|---|
| GET / POST | /admin/categories | Staff:products.view / Staff:categories.manage |
| PATCH / DELETE | /admin/categories/:id | Staff:categories.manage (delete is soft; blocked if active products exist) |
| POST | /admin/categories/reorder | Staff:categories.manage `{ ids: [...] }` |
| GET / POST | /admin/products | Staff:products.view / Staff:products.create |
| GET / PATCH / DELETE | /admin/products/:id | Staff:products.view / products.update / products.delete |
| POST | /admin/products/:id/toggle | Staff:products.update `{ isActive }` |
| POST / PATCH / DELETE | /admin/products/:id/variants[/:variantId] | Staff:products.update (price fields need products.price) |
| POST / PATCH / DELETE | /admin/products/:id/addons[/:addonId] | Staff:products.update |
| POST | /admin/products/:id/images | Staff:products.update (signed upload → register) |
| PATCH / DELETE | /admin/products/:id/images/:imageId | Staff:products.update (order, primary, delete) |
| PUT | /admin/products/:id/availability | Staff:products.update (per branch, day/time windows, sold-out-until) |
| GET / POST / PATCH / DELETE | /admin/cake-options[/:id] | Staff:cake_options.manage |
| GET / POST / PATCH / DELETE | /admin/banners[/:id] | Staff:banners.manage |
| GET / PATCH | /admin/reviews[/:id] | Staff:reviews.moderate (approve, reject, reply) |
| GET / POST / PATCH / DELETE | /admin/coupons[/:id] | Staff:coupons.manage (product and category scopes, limits, first-order) |
| GET | /admin/coupons/:id/usages | Staff:coupons.manage |

## 9. Customers (admin)

| Method | Path | Access |
|---|---|---|
| GET | /admin/customers | Staff:customers.view (`?q=` phone/name/email) |
| GET | /admin/customers/:id | Staff:customers.view (profile, addresses, order history, total purchases, loyalty) |
| PATCH | /admin/customers/:id | Staff:customers.manage (notes, status ACTIVE/SUSPENDED/BLOCKED) |
| POST | /admin/customers/:id/loyalty | Staff:customers.manage (manual adjustment with reason) |
| POST | /admin/customers | Staff:pos.access (quick create from POS: phone + name) |

## 10. POS (`/pos`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /pos/catalog | Staff:pos.access | Compact catalogue for the terminal (cached, includes barcodes) |
| GET | /pos/products/barcode/:code | Staff:pos.access | Scan lookup |
| POST | /pos/sessions | Staff:pos.access | Open `{ terminalId, openingCash }` (409 if already open) |
| GET | /pos/sessions/current | Staff:pos.access | Current session with running totals |
| POST | /pos/sessions/:id/cash-movements | Staff:pos.cash_movement | Pay in / pay out `{ type, amount, reason }` |
| POST | /pos/sessions/:id/close | Staff:pos.session_close | `{ countedCash, notes }` → variance + summary |
| GET | /pos/sessions/:id/report | Staff:pos.access | Shift-wise sales report (print) |
| POST | /pos/sales | Staff:pos.access | Create bill (HELD) `{ items, customerId?, holdLabel? }` |
| PATCH | /pos/sales/:id | Staff:pos.access | Update held bill (items, customer, discount; manual discount needs pos.discount) |
| GET | /pos/sales?status=HELD | Staff:pos.access | Held bills to resume |
| POST | /pos/sales/:id/complete | Staff:pos.access + Idempotency-Key | `{ payments: [{ method, amount, reference? }], amountTendered }`; split tenders must sum to total; returns bill number + receipt payload |
| POST | /pos/sales/:id/cancel | Staff:pos.cancel_bill + manager PIN + Idempotency-Key | `{ reason, authorizerEmployeeCode, authorizerPin }`; reverses stock |
| GET | /pos/sales/:id/receipt | Staff:pos.access | ESC/POS-ready receipt (58/80 mm) and HTML print view |
| GET | /pos/day-close?date= | Staff:pos.session_close | Daily cash closing across sessions |

## 11. Kitchen Display (`/kds`)

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | /kds/tickets?station=FOOD_KITCHEN&status=QUEUED,IN_PROGRESS | Staff:kitchen.view | Queue sorted by priority then due time |
| POST | /kds/tickets/:id/status | Staff:kitchen.update | `{ status }` (QUEUED → IN_PROGRESS → READY → SERVED) |
| POST | /kds/tickets/:id/assign | Staff:kitchen.update | `{ staffId }` |
| POST | /kds/tickets/:id/priority | Staff:orders.update_status | `{ priority }` |
| WS | namespace `/kds`, room `branch:<id>:station:<station>` | Staff:kitchen.view | Events `ticket.created`, `ticket.updated` |

## 12. Inventory and purchasing (`/inventory`, `/purchases`)

| Method | Path | Access |
|---|---|---|
| GET / POST / PATCH / DELETE | /inventory/items[/:id] | Staff:inventory.view / inventory.adjust (finished goods, raw materials, packaging) |
| GET / POST / PATCH | /inventory/ingredients[/:id] | Staff:inventory.view / recipes.manage |
| GET | /inventory/stock | Staff:inventory.view (balances, `?lowStock=true&kind=`) |
| GET | /inventory/items/:id/movements | Staff:inventory.view (stock card / ledger) |
| GET | /inventory/batches | Staff:inventory.view (`?expiringWithinHours=24&expired=true`) |
| POST | /inventory/adjustments | Staff:inventory.adjust + Idempotency-Key `{ inventoryItemId, batchId?, quantity (signed), reason }` |
| POST | /inventory/wastage | Staff:inventory.wastage `{ inventoryItemId, batchId?, quantity, reason, notes }` |
| GET / POST | /inventory/transfers | Staff:inventory.transfer |
| POST | /inventory/transfers/:id/dispatch, /receive | Staff:inventory.transfer |
| GET / POST / PATCH / DELETE | /purchases/suppliers[/:id] | Staff:suppliers.manage |
| GET | /purchases/suppliers/:id/ledger | Staff:purchases.view (invoices, payments, outstanding balance) |
| GET / POST / PATCH | /purchases/orders[/:id] | Staff:purchases.view / purchases.manage |
| POST | /purchases/orders/:id/send, /cancel | Staff:purchases.manage |
| POST | /purchases/grns | Staff:purchases.manage (draft GRN, optionally from PO) |
| POST | /purchases/grns/:id/post | Staff:purchases.manage + Idempotency-Key (creates batches + stock movements) |
| GET / POST | /purchases/invoices | Staff:purchases.view / purchases.manage |
| POST | /purchases/payments | Staff:suppliers.payments `{ supplierId, amount, method, reference, allocations: [{ invoiceId, amount }] }` |

## 13. Production (`/production`)

| Method | Path | Access |
|---|---|---|
| GET / POST / PATCH | /production/recipes[/:id] | Staff:production.view / recipes.manage (new version on edit) |
| POST | /production/recipes/:id/approve | Staff:recipes.manage |
| GET | /production/recipes/:id/cost | Staff:production.view (current ingredient cost per unit) |
| GET / POST / PATCH | /production/orders[/:id] | Staff:production.view / production.manage |
| GET | /production/orders/:id/requirements | Staff:production.view (ingredients needed vs on hand) |
| POST | /production/orders/:id/start | Staff:production.manage or production.record_usage |
| POST | /production/orders/:id/usage | Staff:production.record_usage `{ lines: [{ inventoryItemId, actualQuantity }] }` |
| POST | /production/orders/:id/complete | Staff:production.manage + Idempotency-Key `{ lines: [{ itemId, producedQuantity, rejectedQuantity }] }` |
| POST | /production/orders/:id/quality-check | Staff:production.quality_check `{ passed, notes }` |
| POST | /production/orders/:id/ready | Staff:production.manage |
| POST | /production/wastage | Staff:production.record_usage |
| GET | /production/board?date= | Staff:production.view (bakery queue incl. custom cake orders due) |

## 14. Staff (`/staff`)

| Method | Path | Access |
|---|---|---|
| GET / POST / PATCH | /staff[/:id] | Staff:staff.view / staff.manage (create user + profile, set PIN) |
| POST | /staff/:id/deactivate | Staff:staff.manage (revokes sessions) |
| PUT | /users/:id/roles | Staff:roles.manage `{ roles: [{ roleId, branchId? }] }` (only an owner can grant or remove OWNER; the last owner cannot be removed) |
| GET / POST / PATCH / DELETE | /roles[/:id] | Staff:roles.manage (custom roles) |
| PUT | /roles/:id/permissions | Staff:roles.manage |
| GET | /permissions | Staff:roles.manage |
| GET / POST / PATCH | /staff/shifts[/:id] | Staff:shifts.manage (roster) |
| POST | /staff/attendance/check-in, /check-out | Any staff (self, optional geo check) |
| GET / PUT | /staff/attendance | Staff:attendance.manage (mark / correct) |
| GET / POST / PATCH | /staff/tasks[/:id] | Staff:tasks.manage; GET /staff/me/tasks for tasks.view_own |
| GET | /staff/me/dashboard | Any staff (today's shift, tasks, assigned orders, production tasks) |

## 15. Reports (`/reports`)

All accept `from`, `to`, `branchId`, `groupBy=day|week|month` and `format=json|pdf|xlsx`. Large exports return `202 { jobId }`; poll `GET /reports/jobs/:id` for a download URL.

Every sales report separates **gross sales, discounts, taxes (CGST/SGST/IGST), refunds, net sales**, and, where costs exist, **COGS and gross profit**.

| Path | Access |
|---|---|
| /reports/dashboard | Staff:dashboard.view (today's sales, orders, online vs POS, pending/completed/cancelled, customers, best sellers, low stock, daily and monthly revenue, payment method split) |
| /reports/sales | Staff:reports.view (daily / weekly / monthly) |
| /reports/sales/channels | Staff:reports.view (online vs offline) |
| /reports/sales/catalog-type | Staff:reports.view (food vs bakery) |
| /reports/sales/products, /reports/sales/categories | Staff:reports.view |
| /reports/profit-loss | Staff:reports.financial |
| /reports/purchases, /reports/expenses | Staff:reports.financial |
| /reports/inventory, /reports/wastage | Staff:reports.view |
| /reports/staff-performance | Staff:reports.view |
| /reports/tax (GSTR-1 style HSN summary) | Staff:reports.financial |
| /reports/customers, /reports/payments | Staff:reports.view |

## 16. Expenses, notifications, settings, audit

| Method | Path | Access |
|---|---|---|
| GET / POST / PATCH / DELETE | /expenses[/:id] | Staff:expenses.manage |
| GET / POST | /expense-categories | Staff:expenses.manage |
| GET | /admin/notifications | Staff (own in-app inbox) |
| POST | /admin/notifications/broadcast | Staff:notifications.manage (push/WhatsApp campaign to segment) |
| GET / PATCH | /settings/business | Staff:settings.view / settings.manage |
| GET / PATCH | /settings/branches/:id | Staff:settings.manage (address, geo, radius, minimum order, pickup) |
| PUT | /settings/branches/:id/hours | Staff:settings.manage |
| GET / POST / DELETE | /settings/branches/:id/holidays | Staff:settings.manage |
| GET / PUT | /settings/branches/:id/delivery-rules | Staff:settings.manage |
| GET / POST / PATCH | /settings/branches/:id/slots | Staff:settings.manage |
| GET / POST / PATCH | /settings/tax-rates | Staff:settings.manage |
| GET / PATCH | /settings/invoice, /settings/notifications, /settings/payments | Staff:settings.manage (payment settings never return secrets) |
| GET / POST | /settings/pos-terminals | Staff:settings.manage |
| GET | /audit-logs | Staff:audit_logs.view (`?entityType=&entityId=&actorId=&from=&to=`) |
| POST | /uploads/sign | Staff (any upload permission of the target resource) |

## 17. Real-time events (Socket.IO, namespace per audience)

| Namespace / room | Event | Payload |
|---|---|---|
| `/customer` room `order:<id>` | `order.status` | `{ orderId, status, at, etaMinutes? }` |
| `/staff` room `branch:<id>:orders` | `order.created`, `order.updated` | order summary |
| `/kds` room `branch:<id>:station:<station>` | `ticket.created`, `ticket.updated` | ticket |
| `/staff` room `user:<id>` | `notification` | notification |

Sockets authenticate with the access token in the handshake (`auth.token`) and are re-authorised on token refresh.

## 18. Health and operations

| Method | Path | Access |
|---|---|---|
| GET | /health/live | Public (process up) |
| GET | /health/ready | Public (DB + Redis reachable) |
| GET | /metrics | Internal network only (Prometheus) |
