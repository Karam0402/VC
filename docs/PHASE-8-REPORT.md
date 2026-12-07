# Phase 8 report: stock, purchasing, production and kitchen display

The back of the shop now runs on the same system as the counter and the website. Every gram of butter and every croissant has a ledger: it comes in from a supplier with an expiry date, goes out into a recipe or a sale, and the oldest stock is always used first. Bakers record what they made, managers check it, and the kitchen sees each order on a screen the moment it is confirmed or billed.

## Completed

### Stock (`/inventory`)

- **One ledger for all stock.** Every change (goods received, production, online and counter sales, returns, cancellations, adjustments, counts, wastage, transfers) is a ledger line written in the same database transaction as the action itself. The balance row is locked while it changes, stock can never go below zero, and each line has a reference key so a retry can't post twice.
- **Batches and expiry, oldest first.** Perishables are kept in dated batches. Anything that takes stock (a sale, a recipe, a transfer) takes from the batch that expires first, then from undated stock. Expired batches and batches on hold are not counted as usable and can't be sold or used.
- **Cost.** Weighted average cost and last purchase price are kept per item, so stock value, wastage cost and recipe cost all use real prices.
- **Ready products follow the catalogue.** Product sizes marked "track stock" (pastries, cookies, packed items) get a stock item automatically. Made-to-order items don't.
- **Sales take stock.** Counter bills and online orders take tracked items off the shelf and refuse to sell more than is there ("Only 2 × Croissant left"). The cart warns the customer before checkout. Cancelling a bill or order puts the exact pieces back into the batches they came from; a counter return can put sealed goods back on the shelf if the cashier ticks "Put the items back on the shelf".
- **Stock screens:** stock list with value, low-stock and expiry counts; item page with batches and the ledger; add or remove stock (opening stock, with cost and use-by date); stock count (the system posts the difference); wastage with a reason (burnt, damaged, spilt…) and batch; an expiring list with one-click write-off of expired batches; transfers between branches (draft → sent → received, short deliveries recorded, the earliest expiry and the sending cost travel with the goods).

### Purchasing (`/purchases`)

- Suppliers with GSTIN, payment terms and opening balance; each shows what you owe.
- Purchase orders with GST per line (`PO/…`), marked as ordered, cancelled, part or fully received.
- Goods received (`GRN/…`) against a PO: accepted quantity goes into stock as a batch with its use-by date and cost, rejected quantity doesn't, and you can't receive more than was ordered.
- Supplier bills, linked to a delivery (its value fills in), with the due date from the supplier's terms; overdue bills are flagged.
- Payments by bank transfer, UPI, cash, card or cheque, either against a bill or settling the oldest bills first. Bills lock while a payment is applied so two payments can't overpay.

### Production (`/production`)

- **Recipes** per product (or per size): ingredients with expected loss %, yield, method. Cost per piece and margin at today's ingredient prices. Changing a recipe makes a new version; past batches keep the version they were made with.
- **Production orders** (`PRD/…`) for a day with priority. Each shows what it needs from the stores against what is usable now, and flags shortfalls.
- **Daily plan:** customers' cake and bakery orders due that day that aren't planned yet, and shelf items below their reorder level with a suggested quantity. "Plan all of this" fills a production order.
- **Recording a batch** (one transaction): ingredients come out of the stores oldest-first (refused if the stores can't cover it), standard and actual usage are stored for variance, the good pieces go onto the shelf as a dated batch at their real cost, and rejects are booked as wastage.
- **Quality check:** pass makes the batch ready for sale; fail puts it on hold and writes it off with its cost.

### Kitchen display (`/kitchen`)

- A ticket per station (kitchen, bakery, drinks) is created for an online order when the store confirms it, and for a counter bill when it is paid. Ready shelf items skip the kitchen. Cake details, add-ons and notes print on the ticket. Cancelling the order or bill pulls the ticket.
- Full-screen board with New, Cooking and Ready columns, a station picker (remembered on that screen), waiting time, late and rush markers, tap a dish to tick it off, Start → Ready → Handed over, and Recall.
- Live: the screen updates over Socket.IO the moment anything changes (signed-in kitchen staff only), and falls back to checking every 10 seconds if the connection drops. The connection status is shown on screen. Optional beep for new tickets.
- The customer's order moves with the kitchen: starting a ticket sets "Being prepared", and when every station is ready the order becomes "Ready".

### Also in this phase

- The till shows "N left" / "Sold out" on ready items.
- Staff without the overview (bakers, kitchen, cashiers) now land on the first screen they can use instead of "no access".
- New menu group "Kitchen & stock": Kitchen display, Production, Stock, Purchasing.

## Tests run

| Suite | Result |
|---|---|
| API end-to-end: 20 new across stock and purchasing (opening stock into batches, average cost, edit keeps untouched fields, counts, wastage cost, expiry and write-off, transfers between branches, two tills selling the last piece at once, online order stock set aside and returned, PO → delivery with rejects → bill → payment allocation) and production and kitchen (recipe cost and versions, batch uses oldest ingredients first and stocks output at real cost, shortfall refused, failed quality check writes off, daily plan, counter and online tickets, order status follows the kitchen, cancelled order pulls its ticket, live updates only reach signed-in kitchen staff) + 142 earlier | 162 / 162 pass |
| Shared packages: stock ledger (database), pricing, validation (new check that edits never fill in defaults), API client | 81 / 81 pass |
| Admin in a real browser (Playwright, real API, fresh database, production build): add butter, add a supplier, order 10 kg at ₹450 + 12% GST, receive 10 with 1 rejected and a use-by date (9 kg in stock), bill ₹4,536 and pay it; write a recipe (₹112.50 of butter per cake), plan and bake 2, pass the check, butter down to 8.5 kg; a counter bill appears on the kitchen screen live and is bumped through to handed over — plus the 11 earlier tests | 14 / 14 pass |
| Type check: API, both websites, app, shared packages | Pass |

## Errors found and fixed

- **Edits reset settings they didn't touch (from earlier phases).** The "edit" forms of coupons, tills, categories, add-ons, cake options, addresses, suppliers and stock items filled in default values for fields the edit didn't send. For example, switching a coupon off would also reset it to "whole order", and renaming a till would reset its paper width. All edit schemas now use a new `patchOf()` helper that leaves out defaults, with a test that checks every edit schema.
- Permission checks with two codes meant "needs both". Bakers (who record production) and managers (who plan it) each have one of the two, so neither could record a batch. Added `@RequireAnyPermission` for "either"; existing "needs both" routes are unchanged.
- A shared database left two test orders active, pushing another test's order off the overview queue. The tests now finish their orders.

## Pending (needs you)

- **Your real stock list:** raw materials, packaging, opening quantities, costs and reorder levels. You can enter them in Stock → Add stock item, or send me a spreadsheet and I'll import it.
- **Suppliers and recipes:** supplier names, GSTINs and terms; recipes for your main products (ingredients per batch and yield).
- **Which products are "ready on the shelf"** (track stock) and which are made to order: this decides what the kitchen sees and what the till counts.
- **Kitchen screens:** any tablet or TV with a browser works. Sign in with a kitchen staff account and open `/kitchen`.
- Still open from earlier phases: Cloudinary, Razorpay keys, Google Maps key, Firebase and WhatsApp, GSTIN, printer model, the accountant's GST answers, and the real branch address and state.

## Pending (later phases)

- Low-stock, expiry and production reminders as notifications (push, email, WhatsApp): Phase 9. Today they show on the stock and production screens.
- Stock, wastage, purchase and production reports with PDF/Excel export: Phase 9.
- Staff assignment of tickets and production to named staff with performance: Phase 9 (staff).
- Load tests on the stock ledger under many tills: Phase 10.

## Run it

```bash
pnpm install
pnpm infra:up
pnpm --filter @erp/database db:deploy           # new migration: 20261208090000_finished_goods_items
pnpm --filter @erp/api dev                      # http://localhost:4000
pnpm --filter @erp/web-admin dev                # http://localhost:3001/inventory, /purchases, /production, /kitchen
```

Tests: `pnpm --filter @erp/api test`, then `pnpm --filter @erp/api build && pnpm --filter @erp/web-admin test:e2e`.
