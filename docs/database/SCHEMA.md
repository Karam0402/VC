# Database schema reference

* Source of truth: `packages/database/prisma/schema.prisma`
* Migrations: `packages/database/prisma/migrations/`
* Diagrams: [ER-DIAGRAM.md](./ER-DIAGRAM.md)
* Engine: PostgreSQL 16 (uses `citext`, partial indexes, CHECK constraints, triggers, `NUMERIC`)

## Conventions

| Topic | Rule |
|---|---|
| Primary keys | `uuid` v7 (time ordered, so B-tree inserts stay local; safe to expose in URLs) |
| Names | snake_case tables and columns in Postgres; camelCase in TypeScript via `@map` |
| Money | `NUMERIC(12,2)` INR. Business logic works in integer paise (`packages/shared-types/src/money.ts`) |
| Quantities | `NUMERIC(14,3)` (grams, kg, litres, pieces). Costs per unit `NUMERIC(12,4)` |
| Time | `timestamptz(3)` stored in UTC; branch-local times (`"09:00"`) as `varchar(5)` with the branch timezone in settings |
| Timestamps | `created_at` on every table, `updated_at` on every mutable table |
| Soft delete | `deleted_at` on master data referenced by history: users, products, variants, add-ons, categories, coupons, suppliers, inventory items, addresses, staff profiles, reviews, expenses, branches |
| Snapshots | Orders, POS sales, invoices copy product name, SKU, HSN, price, tax rate and cost at sale time |
| Branch scope | Every operational table has `branch_id` |
| Case-insensitive | `users.email` and `coupons.code` are `citext` |

## Mapping to the tables requested in the brief

Every table from section 12 of the brief exists (with the names below). Extra tables were added where the brief's features need them.

| Brief group | Tables (brief) | Added for completeness |
|---|---|---|
| Users | users, roles, permissions, user_roles, role_permissions, customer_addresses | auth_identities (Google), otp_codes, auth_sessions (refresh tokens), password_reset_tokens, device_tokens (FCM), loyalty_transactions, wishlist_items |
| Products | products, categories, product_images, product_variants, product_addons, product_availability, product_recipes | cake_options (custom cake config), banners (home/festival), tax_rates |
| Orders | carts, cart_items, orders, order_items, order_status_history, payments, refunds, coupons, coupon_usages | order_item_addons, custom_cake_details, coupon_products, coupon_categories, payment_webhook_events, invoices, delivery_time_slots, delivery_charge_rules |
| Inventory | ingredients, inventory_items, stock_batches, stock_movements, suppliers, purchase_orders, purchase_order_items | stock_levels (balance cache), stock_transfers, stock_transfer_items, goods_receipts, goods_receipt_items, purchase_invoices, supplier_payments, supplier_payment_allocations |
| Production | production_orders, production_order_items, recipe_ingredients, production_batches, production_wastage | production_ingredient_usage (standard vs actual), kitchen_tickets, kitchen_ticket_items (KDS) |
| POS | pos_sessions, pos_sales, pos_sale_items, pos_payments, cash_movements | pos_terminals |
| Staff | staff_profiles, staff_attendance, staff_shifts, staff_tasks | |
| Business | business_settings, expenses, notifications, customer_reviews, audit_logs | branches, business_hours, branch_holidays, expense_categories, document_sequences |

Total: 83 tables, 43 enums.

## Migrations

| Migration | Phase | Contents |
|---|---|---|
| `20261207121941_init` | 1 | All tables, enums, indexes, CHECK constraints, partial unique indexes, append-only triggers |
| `*_catalogue_refinements` | 3 | `pg_trgm` extension and trigram index on `products.name` (typo-tolerant search), `products.meta_title/meta_description` (SEO), `product_availability.daily_limit` (made-to-order capacity), one every-day availability row per product and branch, price/prep-time/self-parent checks |

## Database-level rules

Rules that Prisma cannot express are written by hand at the end of the initial migration and are covered by `packages/database/tests/integrity.test.ts` and `stock-ledger.test.ts`.

**CHECK constraints**

* Positive quantities on cart, order and POS lines; positive payment, POS tender and refund amounts.
* `orders.amount_refunded <= amount_paid`; non-negative totals on orders and POS sales.
* `product_variants.selling_price <= mrp`.
* Coupons: value > 0, percentage ≤ 100, `expires_at > starts_at`.
* `stock_levels.quantity_on_hand >= 0`, `stock_batches.quantity_remaining` between 0 and the initial quantity, `stock_movements.quantity <> 0`.
* Ratings 1 to 5. Day-of-week 0 to 6.
* Exactly one source document (order or POS sale) for invoices, kitchen tickets, coupon usages and refunds.
* Stock transfers between two different branches.

**Partial unique indexes**

* One default address per customer; one default variant per product.
* One `OPEN` POS session per terminal.
* One global (branch-less) assignment of a role per user.
* One active recipe per product/variant.

**Append-only tables**

`stock_movements` and `audit_logs` have a trigger that rejects every `UPDATE` and `DELETE`. Corrections are new rows (e.g. `ADJUSTMENT_IN`).

## Transaction and concurrency rules

| Operation | Isolation technique |
|---|---|
| Any stock change | `applyStockMovement()` in `packages/database/src/stock-ledger.ts`: locks the `stock_levels` row (`SELECT … FOR UPDATE`), checks the movement's unique `idempotency_key`, rejects negative balance, updates the batch with a conditional decrement, writes the ledger row and the new balance, all inside the caller's transaction |
| Place order / complete POS bill | Single transaction for document + lines + payments + stock + coupon usage + loyalty + audit. Client `Idempotency-Key` stored in `orders.idempotency_key` / `pos_sales.idempotency_key` (unique) |
| Order status change | Optimistic lock on `orders.version` + allowed transitions from `packages/shared-types/src/order-status.ts` |
| Invoice, bill, PO, GRN numbers | `document_sequences` row locked per branch + document type + financial year, so numbers are consecutive and gap free as GST requires |
| Coupon usage limits | `coupons.used_count` incremented with a conditional update (`used_count < usage_limit_total`) inside the order transaction |
| Razorpay webhooks | `payment_webhook_events (provider, event_id)` unique; processing is idempotent |
| Loyalty | `loyalty_transactions (user_id, type, reference_type, reference_id)` unique |

## Idempotency key formats for stock movements

| Movement | Key |
|---|---|
| Online sale dispatch | `SALE_ONLINE:<order_item_id>:<batch_id or 0>` |
| POS sale | `SALE_POS:<pos_sale_item_id>:<batch_id or 0>` |
| POS cancel / return | `SALE_RETURN:<pos_sale_item_id>:<batch_id or 0>` |
| GRN posting | `PURCHASE_RECEIPT:<goods_receipt_item_id>` |
| Production consumption | `PROD_CONSUME:<production_order_item_id>:<inventory_item_id>:<batch_id or 0>` |
| Production output | `PROD_OUTPUT:<production_batch_id>` |
| Wastage | `WASTAGE:<production_wastage_id>` |
| Transfers | `TRANSFER_OUT:<transfer_item_id>` / `TRANSFER_IN:<transfer_item_id>` |
| Manual adjustment | `ADJUST:<uuid generated once by the client form>` |

## Main indexes (hot paths)

| Query | Index |
|---|---|
| Admin order board by status and date | `orders (branch_id, status, created_at)` |
| Customer order history | `orders (customer_id, created_at)` |
| Cake schedule / delivery slots | `orders (branch_id, scheduled_for)` |
| Product-wise sales reports | `order_items (product_variant_id, created_at)`, `pos_sale_items (product_variant_id, created_at)` |
| Catalogue listing | `products (category_id, is_active)`, `products (catalog_type, is_active, is_featured)` |
| Best sellers | `products (total_sold)` |
| Stock card | `stock_movements (branch_id, inventory_item_id, created_at)` |
| Expiry alerts (FEFO) | `stock_batches (inventory_item_id, expires_at)`, `stock_batches (branch_id, expires_at)` |
| KDS queue | `kitchen_tickets (branch_id, station, status, created_at)` |
| Unread notifications | `notifications (user_id, read_at, created_at)` |
| Audit lookup | `audit_logs (entity_type, entity_id)` |

## Seeded reference data

`pnpm db:seed` is idempotent and seeds configuration only: 54 permissions, 9 roles with default permission sets, business settings, the `MAIN` branch with opening hours, delivery slots and POS terminal `POS1`, GST rates (0/5/12/18%), the 21 food and bakery categories from the brief, 31 custom cake options, 12 expense categories and, when `SEED_OWNER_*` env vars are set, the first owner account. No products, orders or customers are seeded.

## Backups

Production uses managed Postgres with daily snapshots and point-in-time recovery (7 to 35 days). A weekly logical dump (`pg_dump -Fc`) is copied to separate object storage. A restore drill runs monthly against staging. See `infrastructure/deployment/README.md`.
