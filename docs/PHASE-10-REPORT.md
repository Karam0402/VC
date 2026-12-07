# Phase 10 report: testing, security and performance

This phase tested the system as a whole under realistic load and fixed what the tests found. A year of shop data (120,000 orders, 120,000 counter bills, 50,000 customers) was loaded to time every screen and report. The API was then run with 30 shoppers and 8 tills working at once. Security checks now cover every route automatically. Automated accessibility checks were added for the admin app and the website. Numbers on GST bills, invoices and credit notes are now short enough for GST filing.

## Completed

### Security review

- **Route matrix test.** A new test reads the live list of API routes and checks every one: no token gives 401, a customer on a staff route gives 403, and staff with no roles on a permission route gives 403. New routes are covered automatically.
- **Token tampering.** Tokens with `alg: none`, a forged signature, garbage or an expired time are refused.
- **Input handling.** Unknown fields are ignored (a customer can't set their own loyalty balance). SQL text in search boxes is harmless. Bodies over 1 MB are refused. Exports can't carry spreadsheet formulas. Announcement links must be pages of the shop. Errors never show internals.
- **Hardening.** Security headers are checked. Swagger is off by default in production. Production refuses to start with console SMS or email.
- **Dependencies.** All high and critical advisories are fixed. `nodemailer` was upgraded and safe versions of `ws`, `uuid` and `effect` are forced. Three moderate advisories remain in build-time tools; see the review for why they are safe.
- Full write-up against OWASP ASVS: [docs/security/SECURITY-REVIEW.md](security/SECURITY-REVIEW.md).

### Speed with a year of data

`packages/database/perf/volume.sql` loads a year of data into a separate `_perf` database. `apps/api/perf/timings.mjs` times each screen (median of 3 runs, one machine with 4 cores).

| Screen | Before | After |
|---|---|---|
| Overview, last 30 days | 198–237 ms | 105–114 ms |
| Orders, first page | 181 ms | 127–149 ms |
| Order search by number | 336 ms | **45 ms** |
| Order search by customer name | 341 ms | **29 ms** |
| Reports, last 7 days (sales, products, categories, tax, staff) | 16 ms per query without the index | 8–24 ms per report |
| Reports, a whole year (heaviest: categories) | 468 ms | 477 ms (reads every sale, as it should) |
| Customer announcement audience, 50,000 customers | **crashed** | 283–483 ms |
| Excel export, a year of sales | 156 ms | 128–158 ms |
| PDF export, a year of product sales | 319 ms | 285 ms |

What changed:

- New indexes on when an order was placed and when a bill was completed, and on cashier and time for the staff report.
- Trigram indexes on order number, customer phone and customer name. Order search now finds matching customers first, which lets the database use these indexes. Very broad searches such as "9" fall back to the old method, so no order is ever left out.
- The announcement audience is counted and sent with single SQL statements. Before, 50,000 customers went over the database's parameter limit and the request crashed.

Migration: `20261210090000_report_and_search_indexes`.

### Load test

`apps/api/perf/load.mjs` signs up real customers (OTP) and creates real cashiers and tills, then for 60 seconds has 30 shoppers browsing, adding to cart and placing orders, while 8 tills ring up bills. Every basket includes a stock-tracked item, so the stock ledger's locking is tested too. One API process, on the same 4-core machine as the database and the load generator:

| Step | Requests | Per second | Success | Median | 95th percentile |
|---|---|---|---|---|---|
| Browse menu | 862 | 14 | 100% | 34 ms | 60 ms |
| Add to cart | 2,535 | 41 | 100% | 386 ms | 536 ms |
| Checkout quote | 862 | 14 | 100% | 256 ms | 317 ms |
| **Place order** | 862 | 14 | **100%** | 595 ms | 1,085 ms |
| POS quote | 737 | 12 | 100% | 142 ms | 200 ms |
| **POS bill** | 737 | 12 | **100%** | 496 ms | 705 ms |

862 orders and 737 bills in one minute with no errors, no duplicate numbers and no negative stock. That is about 30 times a busy bakery's peak. The API process was the limit (one CPU core, mostly spent in the database client), not the database. In production two or more API instances run behind the load balancer (Phase 11), which scales this about linearly.

### Accessibility

- New automated WCAG 2.1 A and AA checks (axe-core) on every admin screen (23 pages plus sign-in) and on 20 website pages, signed out and signed in with a full cart. They run with the rest of the browser tests.
- Fixes they found:
  - The primary orange button and light grey text were below the 4.5:1 contrast minimum. The button orange is slightly darker, and light grey text is one shade darker, on both web apps. The pale orange "selected" background is a little lighter.
  - The cart link's spoken name didn't match its visible text.
  - The cart totals list was built wrongly.
  - The chart bars on the overview and reports had labels screen readers couldn't use.
  - The "Sign in" link on the register page relied on colour alone; it is now underlined.
- Automated checks find about a third of accessibility problems. A manual keyboard and screen reader (TalkBack, VoiceOver) pass is on the UAT checklist for Phase 11.

### Mobile app test flows (Maestro)

Four flows in `apps/mobile/customer-app/.maestro`:
1. Browse and search.
2. Email sign-in that survives a restart.
3. Add to cart and place a pickup order.
4. Offers switch.

They run against a staging build with `maestro test -e APP_ID=... -e EMAIL=... -e PASSWORD=... -e PRODUCT=... .maestro`. **They have not been run yet.** This environment has no phone or emulator. They need a first run on a staging build in Phase 11, and selectors may need small fixes then. Test IDs were added to the login fields and the home search box for them.

### Offers on/off switch

Customers can now turn offers and new-arrival messages on or off from their profile on the website (Account) and in the app (Account → My profile). It saves straight away. Order updates are always sent. Announcements already skip customers who switched it off.

### GST-ready document numbers

GST rules allow at most 16 characters in a tax invoice, bill or credit note number. These now use a short form:

| Document | Before | Now |
|---|---|---|
| Counter bill | `BILL/MAIN/2026-27/000042` (24) | `MAIN/B26/000042` (15) |
| Tax invoice (online order) | `INV/MAIN/2026-27/000042` (23) | `MAIN/I26/000042` (15) |
| Credit note | `CN/MAIN/2026-27/000042` (22) | `MAIN/C26/000042` (15) |

`26` is the financial year 2026-27. Numbering continues from the same counters, so there are no gaps or repeats, and numbers already issued keep their old form. Orders, purchase orders, goods receipts, production orders and transfers keep the longer, easier-to-read form because they aren't GST documents. Branch codes must be 5 characters or fewer to stay within 16 (the API warns in its log if not). Your accountant can still ask for a different pattern; it is one function (`formatDocumentNumber`) to change.

### Bugs fixed

- Customer announcements to large audiences crashed (above).
- Order search ignored the date filter when both were used.
- Typing `%` or `_` in order search matched everything.

## Tests

| Suite | Result |
|---|---|
| API (vitest, real Postgres and Redis) | 192 / 192 (+17: security 14, document numbers 3) |
| Packages | 81 / 81 |
| Admin browser tests (Playwright) | 19 / 19 (+2 accessibility) |
| Website browser tests (Playwright) | 13 / 13 (+1 accessibility; offers switch added to the account test) |
| Mobile unit tests | 4 / 4 |
| Typecheck and lint, all packages | pass |
| Load test, 60 s, 30 shoppers + 8 tills | 100% success |
| Maestro mobile flows | written, **not run** (no device here) |

## Pending (needs you)

- **Accountant check on the bill and invoice number format** above. It is compliant now, but if they want a different pattern, tell me before go-live.
- **Branch codes:** keep each branch's code to 5 characters or fewer (for example `MAIN`, `BANER`).
- Still open from earlier phases: SMTP details, Cloudinary, Razorpay keys, Google Maps key, Firebase, WhatsApp, GSTIN, printer model, the staff list, cost prices for made-to-order items, and the real branch address and state.

## Pending (later phases)

- First run of the Maestro flows on a staging build, and a manual keyboard and screen reader pass (Phase 11, UAT).
- An outside penetration test before launch is recommended (Phase 11).
- Year-long exports run in the request in under half a second at this volume, so a background export job isn't needed now.

## Run it

```bash
pnpm --filter @erp/database db:deploy        # new migration: 20261210090000_report_and_search_indexes
pnpm --filter @erp/api test                  # includes test/security.test.ts
pnpm --filter @erp/api build && pnpm --filter @erp/web-admin test:e2e && pnpm --filter @erp/web-customer test:e2e
```

Performance tests (never against production): set up the perf database as in [packages/database/perf/README.md](../packages/database/perf/README.md), then

```bash
API=http://localhost:4300 EMAIL=owner@perf.local PASSWORD=OwnerPass1 node apps/api/perf/timings.mjs
# API started with RATE_LIMIT_ENABLED=false and LOG_LEVEL=info, logging to /tmp/load-api.log:
API=http://localhost:4301 EMAIL=owner@perf.local PASSWORD=OwnerPass1 API_LOG=/tmp/load-api.log node apps/api/perf/load.mjs
```
