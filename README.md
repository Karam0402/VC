# Food & Bakery ERP

Omnichannel business management system for a food and bakery business in India: physical shop POS, online food and bakery ordering, home delivery, pickup, custom cakes, bakery production, kitchen display, inventory and purchasing, staff and reports. One backend and one database serve the customer web app, the Android/iOS app and the admin/staff dashboard.

**Status:** all 11 phases are built and tested, and the system is ready to deploy once the business's accounts and keys are in place (see the [Phase 11 report](docs/PHASE-11-REPORT.md)). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/architecture/ARCHITECTURE.md) | System context, decisions, module map, critical flows, security, deployment |
| [ER diagrams](docs/database/ER-DIAGRAM.md) | Entity relationship diagrams per domain |
| [Schema reference](docs/database/SCHEMA.md) | Conventions, table catalogue, integrity rules, transactions, indexes |
| [API specification](docs/api/API-SPEC.md) | REST contract for every module, permissions, errors, idempotency, real-time events |
| [Roadmap](docs/ROADMAP.md) | Phases 1 to 11 and what the business needs to arrange |
| [Local setup](docs/setup/SETUP.md) | Install, database, seed, tests |
| [Phase 1 report](docs/PHASE-1-REPORT.md) | Architecture and database: delivered, tests, pending |
| [Phase 2 report](docs/PHASE-2-REPORT.md) | Auth, roles and API foundation: delivered, tests, pending |
| [Phase 3 report](docs/PHASE-3-REPORT.md) | Products and categories: delivered, tests, pending |
| [Phase 4 report](docs/PHASE-4-REPORT.md) | Customer website and mobile app: delivered, tests, pending |
| [Phase 5 report](docs/PHASE-5-REPORT.md) | Cart, checkout, Razorpay, orders, invoices: delivered, tests, pending |
| [Phase 6 report](docs/PHASE-6-REPORT.md) | Admin dashboard: delivered, tests, pending |
| [Phase 7 report](docs/PHASE-7-REPORT.md) | POS billing: delivered, tests, pending |
| [Phase 8 report](docs/PHASE-8-REPORT.md) | Stock, purchasing, production and kitchen display: delivered, tests, pending |
| [Phase 9 report](docs/PHASE-9-REPORT.md) | Staff, roster, attendance, reports and notifications: delivered, tests, pending |
| [Phase 10 report](docs/PHASE-10-REPORT.md) | Security review, speed with a year of data, load test, accessibility, GST-ready numbers |
| [Security review](docs/security/SECURITY-REVIEW.md) | OWASP ASVS checklist, fixes and accepted advisories |
| [Phase 11 report](docs/PHASE-11-REPORT.md) | Containers, AWS infrastructure, deploy pipeline, backups, go-live checklist |
| [Go-live setup](infrastructure/aws/README.md) | One-time AWS, domain, secrets and GitHub setup; cost |
| [Runbooks](docs/runbooks/RUNBOOKS.md) | Deploy, roll back, restore, alarms, key rotation, festival scaling |
| [Staff guide](docs/guides/ADMIN-USER-GUIDE.md) | How to use every admin screen |
| [App store release](docs/release/APP-STORE-RELEASE.md) | Building and publishing the Android and iOS app |

## Monorepo layout

```
apps/
  api/                     NestJS REST API (auth, roles, profile live; more each phase)
    src/{auth,users,products,categories,orders,payments,inventory,
         production,pos,staff,reports,notifications,settings,common}
  web/
    customer/              Next.js customer storefront (Phase 4+)
    admin/                 Next.js admin + staff + POS + KDS (Phase 6+)
  mobile/
    customer-app/          Expo app for Android and iOS (Phase 4+)
packages/
  database/                Prisma schema, migrations, seed, client, stock ledger
  shared-types/            Permissions and roles, order state machine, money and GST maths
  validation/              zod schemas shared by API and apps
  ui/                      Design tokens (orange / cream / chocolate)
  config/                  Shared TypeScript config
infrastructure/
  docker/                  Local Redis 7 (the database is SQL Server, see docs/setup/SQLSERVER.md)
  deployment/              Production deployment plan
docs/
  architecture/  api/  database/  setup/
```

## Quick start

```bash
pnpm install
pnpm infra:up                                   # Redis in Docker (SQL Server runs on the machine)
cp .env.example .env && cp .env.example packages/database/.env
pnpm db:generate && pnpm db:deploy && pnpm db:seed
pnpm typecheck && pnpm test
```

## Stack

Next.js 16 · React Native (Expo SDK 58) · NestJS 12 · SQL Server · Prisma 7 · Redis 7 · TypeScript 5.9 · Tailwind CSS 4 · Razorpay · Firebase Cloud Messaging · WhatsApp Business Cloud API · Cloudinary or S3 · Google Maps Platform
