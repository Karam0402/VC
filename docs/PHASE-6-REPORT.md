# Phase 6 report: admin dashboard

Staff now run the business from a back-office website (`apps/web/admin`): a sales overview, the orders board, the menu (products, categories, cake options, banners, reviews), customers and loyalty, coupons, store hours and delivery, business and GST details, and roles. What each person sees follows their role, and the API checks every permission again on its side.

## Completed

### API (`apps/api`)

| Area | What it does |
|---|---|
| Dashboard | `GET /admin/dashboard`: net sales, orders, average order, new customers, cancellations and refunds for any date range, compared with the period before. Daily series in India time with empty days filled, top products, splits by payment method, channel and delivery/pickup, live order counts and the queue of orders waiting |
| Customers | Search and sort by spend or orders; detail with addresses, orders, points history and referrals; manual points adjustment that can never go below zero (one conditional update, safe when two people click at once); block and unblock, which signs the customer out everywhere at once |
| Business settings | Shop and legal name, GSTIN, PAN, FSSAI, contacts, prices include GST or not, loyalty rates, referral bonus, cash on delivery and online payment on/off (at least one must stay on), invoice footer and terms |
| Branches | Address and state editor. Picking the state sets the GST state code, and the branch GSTIN must start with that code. Fixes the Phase 5 placeholder state that made every order IGST |
| Holidays | Add and remove store holidays, optionally still taking pre-orders |
| Product list | Staff list now shows on/off, website/app and counter flags |

### Admin website (`apps/web/admin`, port 3001)

* **Sign-in** for staff with email and password. Customer accounts are turned away. Pages remember where you were going.
* **Menu by role**: each section appears only with the right permission (an owner sees everything; a cashier sees orders only). Pages without access show a clear message.
* **Overview**: last 7, 30 or 90 days. Five headline numbers with the change against the previous period, "right now" counts per order stage (each opens the filtered orders board), net sales per day and orders per day charts (hover for exact values, or switch to a table), top products, payment/channel/delivery splits, and the orders waiting to be handled.
* **Orders**: tabs per stage, search by order number, phone or name, delivery/pickup and date filters, refresh every 15 seconds, **CSV export** of the filtered list. The order page shows items (cake details, messages, notes, kitchen station), GST breakdown, payments and refunds, address and distance, slot, history, and buttons for the next allowed step only. Sending out for delivery asks for the delivery person's name and phone (the customer sees them). Cancel with a reason (refunds online payments automatically), partial or full refund through Razorpay, invoice PDF.
* **Products**: search, filter by category and on/off, switch items on or off from the list. Create with several sizes and prices in one go; the edit page has details, GST rate and HSN, kitchen station, prep and order-ahead time, where it is sold, search engine fields, sizes and prices (with cost price for margins), add-ons, **photo upload** (straight to Cloudinary with a signed ticket, main photo, delete), "sold out for today" and serving hours with a daily limit, and delete.
* **Categories**: tree with sub-categories, image, home page and visibility switches; only empty categories can be deleted.
* **Cake options**: weights, flavours (price per kg), egg/eggless, shapes and designs with pictures and extra charges.
* **Banners**: image for wide screens and phones, where it shows, what it opens, start and end time, live/scheduled/ended status.
* **Reviews**: waiting, published and hidden tabs; publish or hide with a store reply.
* **Customers**: search, sort, **CSV export**, detail page with points adjustment and block/unblock.
* **Coupons**: percent or rupees off, cap, minimum order, whole order or chosen categories or products, dates, total and per-customer limits, online/counter, first order only, live/scheduled/expired/used-up status.
* **Store & delivery**: taking online orders, delivery and pickup switches, radius, minimum order, free delivery threshold, pickup time, store location (or "use this device's location"), opening hours per day, delivery charge bands, delivery slots with order limits, holidays.
* **Business details**: branch address and state (with a warning while the state is still the placeholder) and all business settings above.
* **Roles & permissions**: every role with its staff count, a checkbox grid grouped by area, new custom roles, delete unused custom roles. The Owner role always keeps every permission.
* Works on phones and tablets (collapsible menu), never indexed by search engines (`X-Robots-Tag: noindex`), no API address or secret in the browser (same-origin `/api/v1` proxy, refresh token in an httpOnly cookie).

## Tests run

| Suite | Result |
|---|---|
| API end-to-end: 10 new (dashboard totals, series, splits, queue and date validation; customer list and search; points adjustment and the zero floor; block ends sessions and unblock; business settings; branch state sets the GST code and the GSTIN must match; holidays close the store; tax rates; staff product list flags and filters) + 115 earlier | 125 / 125 pass |
| Admin website in a real browser (Playwright, real API, fresh database, production build): sign-in redirect with a wrong then right password; customer account refused; overview numbers and the owner's menu; a delivery order taken from new to delivered with a delivery person, history and invoice download; order search and CSV export; product created with two sizes (selling price above MRP refused first), add-on added, taken off sale from the list; category and coupon created; customer points adjusted, blocked and unblocked; branch state set (warning gone), holiday added, a role's permissions changed and kept after reload | 9 / 9 pass |
| Type check: API, both websites, app, shared packages | Pass |

The admin browser tests run in CI next to the customer website tests.

## Errors found and fixed

* The product page crashed after adding a size, add-on or photo: those API calls return only the changed row, but the page treated the reply as the whole product. It now reloads the product, and the API client types say what really comes back.
* The staff product list had no on/off flags, so the list couldn't show or switch them. The API now adds them.
* The orders-per-day chart showed the gridline labels "0, 1, 1" when the busiest day had one order. Small counts now use a scale of 2.
* "1 orders" in the overview splits now reads "1 order".
* The roles page dropped its "Saved" message as soon as the saved role reloaded.

## Pending (needs you)

* **Cloudinary** (`CLOUDINARY_URL`, from the Cloudinary console) for photo uploads on products, categories, banners and cake options. Without it the upload button says "Image uploads are not configured on this server"; everything else works.
* **Your real branch details**: open Business details, set the address, state, PIN code and GSTIN, and the business GSTIN, PAN and FSSAI number. Until the state is set, every order is billed as IGST.
* Still open from Phase 5: Razorpay keys, Google Maps server key, Firebase and WhatsApp, and the accountant's answers on GST for delivery charges and items with no tax rate.

## Pending (later phases)

* Creating staff accounts and assigning roles from the dashboard: Phase 9 (staff). Until then staff accounts come from the seed or the API (`PUT /users/:id/roles`).
* Counter (POS) sales in the overview: Phase 7. The overview says "online orders only" until then.
* PDF and Excel reports with totals that reconcile with transactions: Phase 9. This phase has CSV export of orders and customers.
* Live order updates over sockets (the board refreshes every 15 seconds for now): Phase 8 with the kitchen display.

## Run it

```bash
pnpm install
pnpm infra:up
pnpm --filter @erp/database db:deploy           # no new migration in this phase
pnpm --filter @erp/api dev                      # http://localhost:4000
pnpm --filter @erp/web-admin dev                # http://localhost:3001 (sign in with SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD)
```

Tests: `pnpm --filter @erp/api test`, then `pnpm --filter @erp/api build && pnpm --filter @erp/web-admin test:e2e`.

Set `API_ORIGIN` for the admin site when the API is not on `http://localhost:4000`, and add the admin site's address to the API's `CORS_ORIGINS`.
