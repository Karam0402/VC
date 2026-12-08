# Development roadmap

Phases follow section 16 of the brief. Each phase ends with: completed features, pending features, tests run, errors fixed, setup instructions, and a pull request for review. The next phase starts only after the previous one is approved.

| Phase | Scope | Main deliverables | Exit criteria |
|---|---|---|---|
| **1. Architecture & database** ✅ done | Architecture, ER diagrams, schema, API contract, monorepo, roadmap | `docs/*`, `packages/database` (schema, migration, seed, stock ledger), `packages/shared-types`, `packages/validation`, `packages/ui` tokens, Docker for Postgres/Redis, CI | Migration applies from zero; integrity + ledger tests pass; docs reviewed |
| **2. Auth, roles, backend foundation** ✅ done ([report](PHASE-2-REPORT.md)) | NestJS app skeleton and cross-cutting concerns | `apps/api`: config, Prisma service, zod pipe, error filter, pino logging, Helmet/CORS, throttling (Redis), JWT + refresh rotation, phone OTP, email/password, Google sign-in, password reset, RBAC guard, audit interceptor, idempotency middleware, document numbering, health checks, Swagger | e2e tests for every auth flow and permission guard |
| **3. Products & categories** ✅ done ([report](PHASE-3-REPORT.md)) | Catalogue management and public catalogue API | Category tree, products, variants, add-ons, images (Cloudinary/S3 signed uploads), availability, cake options, banners, reviews moderation, home feed + Redis cache, search | API tests incl. permission matrix |
| **4. Customer web & mobile apps** ✅ done ([report](PHASE-4-REPORT.md)) | Storefront UI on real APIs | `apps/web/customer` (Next.js) and `apps/mobile/customer-app` (Expo): auth, home, categories, product detail, custom cake builder, wishlist, addresses, profile; shared design system | Lighthouse ≥ 90 on mobile; app builds for Android and iOS (EAS) |
| **5. Cart, checkout, payments, orders** ✅ done ([report](PHASE-5-REPORT.md)) | End-to-end ordering | Pricing engine (GST, coupons, delivery slabs via Google Maps distance, loyalty), Razorpay (UPI, cards, netbanking) with server verification + webhooks, COD/store payment, order lifecycle, tracking, invoices (PDF), reorder, refunds, push + WhatsApp notifications for order events | Payment flows tested in Razorpay test mode; duplicate-submit tests |
| **6. Admin dashboard** ✅ done ([report](PHASE-6-REPORT.md)) | Business management UI | `apps/web/admin`: overview KPIs and charts, products, categories, orders board, customers, coupons, settings; tables, filters, exports | Role-based menu; UI tests on key flows |
| **7. POS billing** ✅ done ([report](PHASE-7-REPORT.md)) | Counter sales | POS screen (PWA), barcode scan, held bills, split payments, thermal receipts (58/80 mm ESC/POS), cancel with manager PIN, cash drawer, shift report, day close | Concurrency and idempotency tests; printer tested on real hardware |
| **8. Inventory, production, kitchen** ✅ done ([report](PHASE-8-REPORT.md)) | Back-of-house | Stock ledger UI, batches/expiry (FEFO), adjustments, transfers, suppliers, PO → GRN → invoice → payment, recipes, production orders with consumption and wastage, KDS with Socket.IO for food kitchen and bakery | Ledger reconciliation tests; expiry jobs tested |
| **9. Staff, reports, notifications** ✅ done ([report](PHASE-9-REPORT.md)) | People and insight | Staff dashboard, shifts, attendance, tasks, performance; all reports with PDF/Excel export; notification centre (push, email, WhatsApp) and alert jobs (low stock, expiry, production reminders) | Report totals reconcile with transactions |
| **10. Testing, security, optimisation** ✅ done ([report](PHASE-10-REPORT.md)) | Hardening | Full e2e suite (Playwright web, Maestro mobile), load test (k6) on checkout and POS, OWASP ASVS review, dependency audit, query plan review, accessibility | No high/critical findings open |
| **11. Deployment & documentation** ✅ built ([report](PHASE-11-REPORT.md)); go-live waits on business accounts | Go live | Production infrastructure (Mumbai region), CI/CD, backups + restore drill, monitoring/alerts, Play Store and App Store submission, admin user guide, runbooks | Business signs off UAT |

## What the business needs to arrange (outside the code)

These have lead times, so it is worth starting early:

| Item | Needed by | Notes |
|---|---|---|
| Razorpay account with KYC | Phase 5 | Test keys are enough until go-live |
| SMS provider with DLT registration (sender ID + OTP template) | Phase 2 | Indian regulation for OTP SMS; WhatsApp OTP is an alternative |
| WhatsApp Business Platform (Meta) number and approved templates | Phase 5 | Order updates and OTP templates need Meta approval |
| Firebase project | Phase 4 | Push notifications for Android and iOS |
| Cloudinary account or AWS S3 bucket | Phase 3 | Product and cake reference images |
| Google Cloud project with Maps / Places / Distance Matrix keys | Phase 5 | Delivery radius and address autocomplete |
| Apple Developer and Google Play developer accounts | Phase 4 (builds), Phase 11 (release) | Apple account takes a few days to verify |
| Domain name and business email | Phase 11 | |
| GSTIN, FSSAI licence number, invoice format | Phase 5 | Printed on invoices and receipts |
| Thermal receipt printer model and barcode scanner | Phase 7 | To test POS printing |
