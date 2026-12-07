# Local setup

## Prerequisites

| Tool | Version |
|---|---|
| Node.js | 22 LTS (`.nvmrc`) |
| pnpm | 10.x (`corepack enable` then `corepack prepare pnpm@10.28.0 --activate`) |
| Docker Desktop | Any recent version (for Postgres 16 and Redis 7) |

Windows users: run the commands in PowerShell or Git Bash from the repo folder (for example `D:\Projects\VC`).

## 1. Install

```bash
git clone https://github.com/karam0402/vc.git
cd vc
pnpm install
```

## 2. Start Postgres and Redis

```bash
pnpm infra:up
```

This starts Postgres on `localhost:5432` (user `erp`, password `erp_dev_password`, databases `food_bakery_erp` and `food_bakery_erp_test`) and Redis on `localhost:6379`.

## 3. Environment variables

```bash
cp .env.example .env
cp .env.example packages/database/.env
```

Edit `SEED_OWNER_EMAIL`, `SEED_OWNER_PHONE` and `SEED_OWNER_PASSWORD` to create your owner login. Never commit `.env` files.

## 4. Create the database

```bash
pnpm db:generate   # generate the typed Prisma client
pnpm db:deploy     # apply all migrations
pnpm db:seed       # roles, permissions, categories, cake options, owner account
```

Browse the data with `pnpm db:studio`.

## 5. Run checks

```bash
pnpm typecheck
pnpm test          # unit tests + database integration tests (uses TEST_DATABASE_URL)
```

The database tests drop and rebuild the schema in `TEST_DATABASE_URL` on every run, so never point it at a database with real data.

## Changing the schema

1. Edit `packages/database/prisma/schema.prisma`.
2. `pnpm db:migrate --name <short_description>` creates and applies a new migration.
3. Commit the schema and the new migration folder together.
4. Never edit a migration that has been applied to staging or production. The hand-written rules at the end of the `init` migration (CHECK constraints, partial indexes, triggers) must be repeated in a new migration if a table they cover is recreated.

## Troubleshooting

| Problem | Fix |
|---|---|
| `DATABASE_URL is not set` | Create `packages/database/.env` (step 3) |
| Port 5432 already in use | Stop your local Postgres, or change the port mapping in `infrastructure/docker/docker-compose.yml` and in the URLs |
| `extension "citext" is not available` | Use the provided Postgres 16 image; managed Postgres (RDS, Cloud SQL, Neon, Supabase) supports `citext` |
