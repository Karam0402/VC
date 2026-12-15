# apps/api: NestJS REST API

Phase 2 built the foundation (`common`, `config`, `auth`, `roles`, `users`, `health`). Each later phase adds its module folder from the table below.

Run: `pnpm --filter @erp/api dev` (see `docs/setup/SETUP.md`). Tests: `pnpm --filter @erp/api test` (needs SQL Server and Redis).

| Folder | Module | Phase |
|---|---|---|
| `src/common` | Prisma service, config, zod pipe, error filter, logging, audit interceptor, idempotency, document numbering, health | 2 |
| `src/auth` | OTP, email/password, Google, JWT + refresh rotation, guards | 2 |
| `src/users` | Profiles, addresses, wishlist, loyalty, referrals | 2, 4 |
| `src/categories`, `src/products` | Catalogue | 3 |
| `src/orders`, `src/payments` | Cart, pricing, checkout, Razorpay, refunds, invoices | 5 |
| `src/pos` | POS sessions, bills, tenders, cash | 7 |
| `src/inventory`, `src/production` | Stock ledger, purchasing, recipes, production, KDS | 8 |
| `src/roles` | Roles, permissions, role assignment | 2 |
| `src/staff`, `src/reports`, `src/notifications` | Staff, reports, notifications | 9 |
| `src/settings` | Business and branch settings | 2 to 6 |

Contract: [`docs/api/API-SPEC.md`](../../docs/api/API-SPEC.md). Database access goes through `@erp/database`; every stock change goes through `applyStockMovement()`.
