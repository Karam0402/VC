# Phase 1 report: architecture, requirements and database schema

Date: 7 Dec 2026

## Completed

| Deliverable | Where |
|---|---|
| Architecture document (context diagram, 12 architecture decisions, module map, order / POS / production / KDS flows, security controls, scale targets, environments) | `docs/architecture/ARCHITECTURE.md` |
| ER diagrams for all 7 domains (Mermaid, verified to render) | `docs/database/ER-DIAGRAM.md` |
| PostgreSQL schema: 83 tables, 43 enums, UUID v7 keys, DECIMAL money and quantities, soft delete, snapshots, branch scope | `packages/database/prisma/schema.prisma` |
| Initial migration incl. hand-written CHECK constraints, partial unique indexes and append-only triggers | `packages/database/prisma/migrations/` |
| Schema reference (conventions, mapping to the brief's table list, integrity rules, transaction and idempotency rules, indexes, backups) | `docs/database/SCHEMA.md` |
| Idempotent seed: 54 permissions, 9 roles, business settings, MAIN branch, hours, delivery slots, POS terminal, GST rates, 21 food and bakery categories, 31 cake options, expense categories, owner account | `packages/database/prisma/seed/` |
| Stock ledger primitive `applyStockMovement()` (row lock, idempotency key, no negative stock, batch aware) | `packages/database/src/stock-ledger.ts` |
| REST API specification for every module (auth, catalogue, cart/checkout, orders, payments, POS, KDS, inventory, purchasing, production, staff, reports, settings, real-time events) | `docs/api/API-SPEC.md` |
| Shared business rules: permission catalogue and default roles, order status state machine, paise money maths, GST split, round-off, coupon discount | `packages/shared-types/` |
| Shared validation (Indian mobile, PIN code, GSTIN, money, password, auth payloads) | `packages/validation/` |
| Design tokens (warm orange, cream, chocolate brown, status colours, veg/non-veg marks) | `packages/ui/` |
| Monorepo (pnpm + Turborepo), app folders with module layout, Docker Compose for Postgres + Redis, GitHub Actions CI | repo root, `apps/`, `infrastructure/`, `.github/` |
| Roadmap for Phases 2 to 11 plus the accounts the business must arrange | `docs/ROADMAP.md` |
| Setup instructions | `docs/setup/SETUP.md` |

## Tests run

| Suite | Result |
|---|---|
| `prisma validate` and `prisma migrate diff` (schema vs migrated database) | Valid, no drift |
| Migrations applied from an empty Postgres 16 database | Pass |
| `@erp/database` integration tests (seed idempotency, owner permissions, citext uniqueness, coupon rules, one open POS session, role uniqueness, default address, price ≤ MRP, invoice source, rating range, stock ledger: idempotency, 5 concurrent duplicate submissions, 10 concurrent sales, no negative stock, batch tracking, append-only ledger, rollback) | 21 / 21 pass |
| `@erp/shared-types` unit tests (order transitions, GST, paise, coupons) | 18 / 18 pass |
| `@erp/validation` unit tests | 12 / 12 pass |
| TypeScript type check, all packages | Pass |

## Errors found and fixed during the phase

* The append-only trigger used SQLSTATE `restrict_violation`, which Prisma reports as a misleading "foreign key constraint violated" error. Changed to a plain exception with a clear message.
* A seed test assumed an empty product table while other test files create products. The test now checks only what the seed itself creates.
* Packages were type-checked with NodeNext resolution, which requires `.js` import suffixes in TypeScript source. Switched the shared config to bundler resolution because packages are consumed as TypeScript source.

## Pending (by phase)

* Phase 2: NestJS API foundation, all authentication flows, RBAC guards, audit and idempotency middleware.
* Phases 3 to 11 as listed in `docs/ROADMAP.md`. No application screens or endpoints exist yet; that is by design for Phase 1.
* External accounts (Razorpay, SMS DLT, WhatsApp, Firebase, Cloudinary/S3, Google Maps, app stores) are listed in the roadmap.

## Decisions worth a look before Phase 2

1. **Online orders and POS sales are separate tables** (`orders` and `pos_sales`), as in the brief. Reports combine them. The alternative, one `sales` table with a channel column, would simplify reports but makes the two very different workflows share one wide table.
2. **POS and Kitchen Display live inside the admin web app** as installable PWAs rather than separate desktop apps. Offline POS billing (internet down at the shop) is not in Phase 7 scope; it can be added later with a local queue.
3. **Prices include GST by default** (`business_settings.prices_include_tax = true`), matching menu-price retail practice. It can be switched off.
