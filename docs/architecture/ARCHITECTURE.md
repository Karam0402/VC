# Food & Bakery ERP: Architecture

Status: Phase 1 (approved design baseline). Owner: Karam. Last updated: 7 Dec 2026.

## 1. Goals and constraints

The system runs a real Indian food and bakery business that sells through a physical shop (POS), online food and bakery ordering, home delivery and customer pickup. Three user types (Customer, Admin/Owner, Staff) use four clients that share **one backend and one database**:

| Client | Users | Tech |
|---|---|---|
| Customer web app (`apps/web/customer`) | Customers | Next.js 16 (App Router), TypeScript, Tailwind CSS 4 |
| Customer mobile app (`apps/mobile/customer-app`) | Customers | React Native + Expo SDK 58, TypeScript |
| Admin & staff dashboard (`apps/web/admin`) | Owner, admin, all staff roles. Includes POS and Kitchen Display screens | Next.js 16, TypeScript, Tailwind CSS 4 |
| REST API (`apps/api`) | All clients | NestJS 12 on Node.js 22 LTS |

Non-negotiables taken from the brief:

* Every feature is backed by real APIs and the database; no hardcoded production data.
* Money and stock changes are transactional, idempotent and auditable. Stock is never deducted twice.
* Secrets (Razorpay, WhatsApp, Firebase admin, S3) live only on the server.
* One shop today, multiple branches later without a schema rewrite.
* INR, GST (CGST/SGST/IGST), Indian phone numbers, PIN codes and FSSAI details are first-class.

## 2. System context

```mermaid
flowchart LR
  subgraph Clients
    CW[Customer Web<br/>Next.js]
    CM[Customer App<br/>Expo Android / iOS]
    AD[Admin + Staff Dashboard<br/>Next.js: Admin, POS, KDS]
  end

  subgraph Backend["Backend (Docker, behind HTTPS load balancer)"]
    API[NestJS REST API<br/>/api/v1]
    WS[Socket.IO gateway<br/>KDS + live order status]
    WK[BullMQ workers<br/>notifications, reports, expiry scans]
  end

  PG[(PostgreSQL 16)]
  RD[(Redis 7)]

  subgraph External
    RZP[Razorpay]
    FCM[Firebase Cloud Messaging]
    WA[WhatsApp Business Cloud API]
    SMS[SMS gateway for OTP<br/>DLT registered]
    MAIL[SMTP / SES]
    MEDIA[Cloudinary or S3]
    MAPS[Google Maps Platform]
  end

  CW & CM & AD -->|HTTPS JSON + JWT| API
  AD <-->|WSS| WS
  CW & CM <-->|WSS order tracking| WS
  API --> PG
  API --> RD
  WK --> PG
  WK --> RD
  API -->|create order, refunds| RZP
  RZP -->|signed webhooks| API
  WK --> FCM & WA & SMS & MAIL
  API -->|signed upload params| MEDIA
  CW & CM & AD -->|direct signed upload| MEDIA
  API -->|distance matrix| MAPS
```

## 3. Key architecture decisions

| # | Decision | Why | Alternatives rejected |
|---|---|---|---|
| ADR-1 | **Modular monolith** in NestJS (one deployable, strict module boundaries) | One small team, one database, strong transactional needs (order + payment + stock in one DB transaction). Modules can be split into services later if load demands. | Microservices: distributed transactions for every sale, far more ops cost. |
| ADR-2 | **PostgreSQL + Prisma 7** with the `pg` driver adapter | Relational integrity, DECIMAL money, row locks, partial indexes, CHECK constraints. Prisma gives typed queries and versioned migrations. | MongoDB: weak multi-document transactions and no FK integrity for an ERP. |
| ADR-3 | **pnpm workspaces + Turborepo** monorepo | Shared TypeScript types, validation and design tokens across API, web and mobile; one CI. | Polyrepo: types drift between apps. |
| ADR-4 | **Shared zod schemas** (`packages/validation`) used by API pipes and client forms | One definition of a valid phone, GSTIN, amount, address. | class-validator only: cannot run in React Native forms. |
| ADR-5 | **Stock ledger** (`stock_movements`, append-only) + cached balance (`stock_levels`) | Full audit trail, rebuildable balances, idempotency key per movement makes double deduction impossible. | Mutating a quantity column directly: no history, race conditions. |
| ADR-6 | **Integer paise** in business logic, `DECIMAL(12,2)` in the database | No floating point errors in GST, discounts and round-off. | JS floats. |
| ADR-7 | **Short-lived JWT access token (15 min) + rotating refresh token** stored hashed in `auth_sessions` | Stateless API auth, per-device logout, theft detection on refresh reuse. | Long-lived JWTs: cannot revoke. |
| ADR-8 | **RBAC with permission codes** (`orders.update_status`), roles editable by the owner, optional branch scope on role assignment | Brief requires admin-defined staff permissions and future branches. | Hardcoded role checks. |
| ADR-9 | **POS and KDS are routes inside the admin Next.js app**, installable as a PWA | One codebase for staff, works on counter PCs and tablets; thermal printing via ESC/POS over a local print bridge or browser print. | Separate Electron app (can be added later for offline POS). |
| ADR-10 | **Redis** for cache, rate limits, OTP throttling, Socket.IO adapter and BullMQ queues | One dependency covering all background needs. | Separate message broker. |
| ADR-11 | **Direct-to-storage signed uploads** (Cloudinary signed params or S3 presigned POST) with server-side type and size limits | API never streams large files; secrets stay server-side. | Uploading through the API. |
| ADR-12 | **Branch-scoped data** (`branch_id` on every operational table) from day one | Multi-branch later is configuration, not migration. | Single-tenant schema. |

## 4. Backend module map (`apps/api/src`)

Each folder is a NestJS module with `controller → service → repository (Prisma)` layering. Modules talk to each other through exported services, never through each other's tables.

| Module | Responsibility | Main tables |
|---|---|---|
| `auth` | OTP login, email/password, Google sign-in, refresh rotation, password reset, guards | users, auth_identities, otp_codes, auth_sessions, password_reset_tokens |
| `users` | Profiles, addresses, customer admin view, loyalty, referrals, wishlist | users, customer_addresses, loyalty_transactions, wishlist_items |
| `categories` | Category tree, banners for categories, display order | categories |
| `products` | Products, variants, images, add-ons, availability, cake options, reviews, home feed | products, product_* , cake_options, banners, customer_reviews |
| `orders` | Cart, pricing engine, checkout, coupons, order lifecycle, invoices | carts, cart_items, orders, order_*, coupons, coupon_*, invoices |
| `payments` | Razorpay orders, signature verification, webhooks, refunds | payments, payment_webhook_events, refunds |
| `pos` | Terminals, sessions, held bills, split tenders, cash drawer, day close | pos_* , cash_movements |
| `inventory` | Stock ledger, batches, adjustments, transfers, suppliers, purchasing, expiry | inventory_items, ingredients, stock_*, suppliers, purchase_*, goods_receipt*, supplier_payment* |
| `production` | Recipes, production orders, batches, ingredient usage, wastage, KDS tickets | product_recipes, recipe_ingredients, production_*, kitchen_ticket* |
| `staff` | Staff profiles, roles and permissions, shifts, attendance, tasks | staff_*, roles, permissions, user_roles, role_permissions |
| `reports` | Sales, tax, P&L, inventory, wastage, staff, exports (PDF/Excel) | read models over all tables, expenses |
| `notifications` | Templates, channel routing (push, email, WhatsApp, SMS, in-app), device tokens | notifications, device_tokens |
| `settings` | Business settings, branch settings, hours, holidays, delivery rules, slots, tax rates | business_settings, branches, business_hours, branch_holidays, delivery_*, tax_rates |
| `common` (infrastructure) | Prisma service, audit interceptor, idempotency middleware, document numbering, error filter, logging, health checks | audit_logs, document_sequences |

## 5. Critical business flows

### 5.1 Online order with Razorpay

```mermaid
sequenceDiagram
  autonumber
  participant App as Customer app
  participant API
  participant DB as Postgres
  participant RZP as Razorpay
  App->>API: POST /checkout/quote (cart, address, slot, coupon)
  API->>DB: price lines, GST, delivery charge, coupon rules
  API-->>App: quote (server-computed totals)
  App->>API: POST /orders (Idempotency-Key)
  API->>DB: TX: create order PENDING_PAYMENT + items snapshot + reserve tracked stock
  API->>RZP: create Razorpay order (amount in paise)
  API-->>App: orderId, razorpayOrderId, key_id (public)
  App->>RZP: Checkout (UPI / card / netbanking)
  RZP-->>App: payment_id, signature
  App->>API: POST /payments/razorpay/verify
  API->>API: HMAC-SHA256(order_id|payment_id, key_secret) == signature?
  API->>DB: TX: payment CAPTURED, order PLACED, status history, coupon usage, KDS tickets, convert reservation to SALE_ONLINE movement
  API-->>App: order PLACED
  RZP-->>API: webhook payment.captured (signed, idempotent by event id)
  Note over API: Webhook path performs the same idempotent transition, so a closed app still completes the order
  API-->>App: push + socket: status updates
```

* Totals are always recomputed on the server; client totals are display-only.
* COD orders skip Razorpay and go straight to `PLACED` with `payment_status = UNPAID`; cash is recorded on delivery.
* A scheduled job cancels `PENDING_PAYMENT` orders after 30 minutes and releases reservations.

### 5.2 POS sale

1. Cashier opens a `pos_session` with opening float (one open session per terminal, enforced by a partial unique index).
2. Bill is built client-side; **Hold** saves it as `pos_sales.status = HELD` (no stock effect).
3. **Complete** runs one transaction: allocate gap-free bill number from `document_sequences` (row lock), write items with tax snapshot, write `pos_payments` (split tenders must sum to grand total), cash tender creates `cash_movements`, call `applyStockMovement` for every tracked line with key `SALE_POS:<pos_sale_item_id>[:batch]`, update customer loyalty, write audit log, create KDS ticket for made-to-order items.
4. Terminal sends an `Idempotency-Key` per bill; replaying the request returns the stored result.
5. **Cancel** after completion requires `pos.cancel_bill` and a manager PIN (`cancel_authorized_by_id`), and reverses stock with `SALE_RETURN` movements.
6. **Day close**: counted cash vs expected (opening + cash sales − cash refunds ± pay in/out), variance stored with a frozen summary per payment method.

### 5.3 Bakery production

`PLANNED → IN_PROGRESS → COMPLETED → QUALITY_CHECKED → READY_FOR_SALE`

* Planning locks a recipe version onto each production line.
* On **Completed**, in one transaction: standard usage = recipe quantity × (produced ÷ yield) × (1 + wastage %); staff may record actual usage (`production_ingredient_usage`); raw materials are consumed FEFO from batches via `PRODUCTION_CONSUMPTION` movements keyed `PROD_CONSUME:<line>:<ingredient>:<batch>`; a `production_batch` and a finished-goods `stock_batch` (with expiry from shelf life) are created and receive a `PRODUCTION_OUTPUT` movement.
* Wastage is recorded with reason and cost and posts a `WASTAGE` movement.
* Hourly job raises near-expiry and expired alerts from `stock_batches.expires_at`.

### 5.4 Kitchen Display System

Placed orders and POS bills with made-to-order items create one `kitchen_ticket` per station (`FOOD_KITCHEN`, `BAKERY`, `BEVERAGE`). Staff tablets subscribe over Socket.IO to `branch:<id>:station:<station>`. Status changes are REST calls (auditable) that broadcast to the room and update the customer's order status.

## 6. Security

| Area | Control |
|---|---|
| Passwords, PINs | Argon2id (`@node-rs/argon2`); POS PIN hashed separately |
| OTP | 6 digits, hashed, 5 min expiry, max 5 attempts, 3 sends per 15 min per number and per IP (Redis); delivered through DLT-registered SMS template or WhatsApp authentication template |
| Tokens | Access JWT 15 min (HS256 now, RS256 when multiple services verify); refresh token 30 days, random 256-bit, stored as SHA-256, rotated on every use; reuse of a rotated token revokes the whole session family |
| Authorization | Global `JwtAuthGuard` + `PermissionsGuard` (`@RequirePermissions`) + ownership checks for customer resources + branch scope from `user_roles.branch_id` |
| Input | zod validation pipe on every body, query and param; unknown keys stripped |
| Rate limiting | `@nestjs/throttler` with Redis storage; strict buckets on auth, OTP and checkout |
| Payments | Razorpay signature verified server-side with key secret; webhooks verified with webhook secret; amount re-checked against DB; secrets only in server env |
| Uploads | Signed, expiring upload params; MIME allow-list (jpeg, png, webp), 5 MB cap, server re-validates the stored asset |
| Transport | HTTPS only, HSTS, Helmet headers, strict CORS allow-list |
| Audit | `audit_logs` (append-only trigger) for price changes, refunds, cancellations, stock adjustments, role changes, settings changes |
| Data | Daily automated Postgres backups with point-in-time recovery, monthly restore drill |
| Observability | Structured JSON logs (pino) with request id, Sentry for errors, health endpoints, Prometheus metrics |

## 7. Performance and scale

* Initial target: 1 branch, ~500 online orders and ~1,500 POS bills per day, 20 concurrent staff. A single API container (2 vCPU / 4 GB) plus managed Postgres and Redis is enough; the API is stateless and scales horizontally.
* Read-heavy catalogue and home feed cached in Redis (5 min TTL, busted on admin edits). Product lists paginated; images served via CDN with responsive sizes.
* Reports read from indexed transactional tables; heavy exports run as background jobs and are delivered as download links.
* Hot paths are indexed (see `docs/database/SCHEMA.md`).

## 8. Environments and deployment

| Env | Purpose | Infra |
|---|---|---|
| local | Development | `infrastructure/docker/docker-compose.yml` (Postgres 16, Redis 7) |
| staging | QA, Razorpay test mode | Same images as prod, separate database |
| production | Live business | Containers on a managed platform in the Mumbai region (AWS ap-south-1 or equivalent), managed Postgres with PITR, managed Redis, Vercel or container hosting for Next.js, EAS Build + store submission for mobile |

CI (GitHub Actions) runs install, Prisma validate, migrations from zero against a Postgres service, type checks and tests on every pull request. Migrations are applied with `prisma migrate deploy` as a release step before the new API version starts.

## 9. Repository layout

See the root `README.md` for the full tree. Summary:

```
apps/
  api/                    NestJS REST API + Socket.IO + workers
  web/customer/           Next.js storefront
  web/admin/              Next.js admin, staff, POS and KDS
  mobile/customer-app/    Expo app (Android + iOS)
packages/
  database/               Prisma schema, migrations, seed, client, stock ledger
  shared-types/           Permissions, roles, order state machine, money/GST maths
  validation/             zod schemas shared by API and clients
  ui/                     Design tokens (+ shared components from Phase 4)
  config/                 Shared tsconfig
infrastructure/docker/    Local and production container definitions
infrastructure/deployment/ Deployment runbooks
docs/                     Architecture, database, API, setup, roadmap
```
