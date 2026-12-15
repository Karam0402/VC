# SQL Server

The ERP stores its data in Microsoft SQL Server (it moved from PostgreSQL in December 2026).
Locally it runs against SQL Server Express with Windows authentication; nothing goes in Docker
except Redis.

## What you need

| Tool | Notes |
|---|---|
| SQL Server 2019 or later (Express is fine) | The default local instance name is `localhost\SQLEXPRESS` |
| Microsoft ODBC Driver 18 for SQL Server | Installed with SQL Server Management Studio, or on its own from Microsoft |
| `sqlcmd` (optional) | For running SQL by hand. Add `-C` to trust the local self-signed certificate |

The API talks to SQL Server through `msnodesqlv8` (ODBC), not the usual `tedious` driver,
because `tedious` cannot sign in with Windows authentication and needs TCP/IP. ODBC works over
the local shared-memory connection, so TCP/IP and the SQL Browser service can stay switched off.

## Connection strings

`DATABASE_URL` and the test URLs are ODBC connection strings. In `.env` files, wrap them in
single quotes so the backslash and the semicolons are kept as they are:

```
DATABASE_URL='Driver={ODBC Driver 18 for SQL Server};Server=localhost\SQLEXPRESS;Trusted_Connection=yes;TrustServerCertificate=yes;Database=VelvetCrust;'
TEST_DATABASE_URL='Driver={ODBC Driver 18 for SQL Server};Server=localhost\SQLEXPRESS;Trusted_Connection=yes;TrustServerCertificate=yes;Database=VelvetCrust_test;'
API_TEST_DATABASE_URL='Driver={ODBC Driver 18 for SQL Server};Server=localhost\SQLEXPRESS;Trusted_Connection=yes;TrustServerCertificate=yes;Database=VelvetCrust_e2e;'
```

On a server with SQL authentication, use `Server=host,1433;UID=user;PWD=secret;` instead of
`Trusted_Connection=yes`. Never put the app's tables in `master`.

| Database | Used by |
|---|---|
| `VelvetCrust` | The app (development data) |
| `VelvetCrust_test` | Database package tests (wiped on every run) |
| `VelvetCrust_e2e` | API tests and browser tests (wiped on every run) |

The scripts only ever wipe databases whose names end in `_test`, `_e2e` or `_perf`.

## Create the database

```bash
pnpm db:generate   # typed Prisma client
pnpm db:deploy     # creates the database if needed and applies migrations
pnpm db:seed       # roles, permissions, categories, owner account
```

`pnpm db:deploy` runs `packages/database/scripts/migrate.ts`, a small runner that keeps the
same `_prisma_migrations` table as Prisma. It replaces `prisma migrate deploy`, which needs
TCP/IP. New databases get `AUTO_CLOSE OFF` (Express turns it on by default, which makes
connections slow).

## Changing the schema

`prisma migrate dev` needs a TCP connection and a shadow database, so write migrations with
`prisma migrate diff` instead:

```bash
cd packages/database
# 1. keep the schema as it was at the last migration, then edit prisma/schema.prisma
git show HEAD:packages/database/prisma/schema.prisma > old.prisma
# 2. generate the SQL for the change (works offline, no shadow database needed)
pnpm exec prisma migrate diff --from-schema old.prisma --to-schema prisma/schema.prisma --script > change.sql
# 3. check change.sql, move it to prisma/migrations/<timestamp>_<name>/migration.sql, delete old.prisma
pnpm db:deploy
```

The hand-written rules at the end of `20261215000000_sqlserver_init` (CHECK constraints,
filtered unique indexes, and the triggers that keep `stock_movements` and `audit_logs`
append-only) must be repeated in a new migration if a table they cover is recreated.

## Differences from PostgreSQL that matter in code

- **No enums.** Enum columns are `NVARCHAR`. The allowed values and their TypeScript types are in
  `packages/database/src/enums.ts`, and CHECK constraints are not used for them, so validate input.
- **No JSON or array columns.** They are `NVARCHAR(MAX)` holding JSON text. A Prisma client
  extension (`src/json-extension.ts`, field list in `src/json-fields.ts`) parses them on read and
  stringifies objects on write. Their static type is `string`, so use `toJson()` / `fromJson()`.
  In raw SQL, use `JSON_VALUE`, `OPENJSON` and `JSON_PATH_EXISTS`.
- **Case-insensitive by default.** The database collation is case-insensitive, so unique emails
  and coupon codes, `contains` filters and `LIKE` ignore case without `mode: "insensitive"`
  (which SQL Server does not support).
- **One NULL per unique index.** Unique columns that can be NULL use filtered unique indexes
  (`WHERE col IS NOT NULL`).
- **Raw SQL is T-SQL.** `TOP` / `OFFSET … FETCH` instead of `LIMIT`, `OUTPUT inserted.*` instead of
  `RETURNING`, `WITH (UPDLOCK, ROWLOCK, HOLDLOCK)` instead of `FOR UPDATE`, `MERGE` instead of
  `ON CONFLICT`, `OUTER APPLY` instead of `LATERAL`, `DATEADD(minute, 330, …)` for IST dates, and
  `LIKE` wildcards escaped with brackets (`[%]`, `[_]`).
- **Fuzzy product search** uses `SOUNDEX`/`DIFFERENCE` on name words instead of trigram
  similarity, so it is less forgiving of typos.
- **Foreign keys** use `NO ACTION` except the explicit `Cascade` relations, because SQL Server
  rejects multiple cascade paths.

## Worker threads

`msnodesqlv8` runs each query on a libuv worker thread. The adapter keeps the connection pool
one smaller than `UV_THREADPOOL_SIZE` (default 4, so 3 connections), so queries waiting on a lock
can never starve the transaction that holds it. The start scripts and test configs set
`UV_THREADPOOL_SIZE=16` for a pool of 10. Set it in the environment before Node starts; setting
it from code is too late.

## Troubleshooting

| Problem | Fix |
|---|---|
| `Data source name not found` | Install ODBC Driver 18, or change `Driver=` to the version you have |
| `The certificate chain was issued by an authority that is not trusted` | Add `TrustServerCertificate=yes` (local only) |
| `Login failed for user` | Your Windows account needs a login on the instance; for SQL auth check `UID`/`PWD` |
| `Query timeout expired` right after creating a database | `AUTO_CLOSE` is on: `ALTER DATABASE [name] SET AUTO_CLOSE OFF` |
