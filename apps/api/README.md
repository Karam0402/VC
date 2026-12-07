# apps/api: NestJS REST API

Built in **Phase 2** (foundation) and extended module by module in Phases 3 to 9. The module folders exist now so the structure from the architecture document is visible; they contain no code yet.

| Folder | Module | Phase |
|---|---|---|
| `src/common` | Prisma service, config, zod pipe, error filter, logging, audit interceptor, idempotency, document numbering, health | 2 |
| `src/auth` | OTP, email/password, Google, JWT + refresh rotation, guards | 2 |
| `src/users` | Profiles, addresses, wishlist, loyalty, referrals | 2, 4 |
| `src/categories`, `src/products` | Catalogue | 3 |
| `src/orders`, `src/payments` | Cart, pricing, checkout, Razorpay, refunds, invoices | 5 |
| `src/pos` | POS sessions, bills, tenders, cash | 7 |
| `src/inventory`, `src/production` | Stock ledger, purchasing, recipes, production, KDS | 8 |
| `src/staff`, `src/reports`, `src/notifications` | Staff, reports, notifications | 9 |
| `src/settings` | Business and branch settings | 2 to 6 |

Contract: [`docs/api/API-SPEC.md`](../../docs/api/API-SPEC.md). Database access goes through `@erp/database`; every stock change goes through `applyStockMovement()`.
