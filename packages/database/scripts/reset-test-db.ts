/**
 * Rebuild a throwaway database (end-to-end tests): create it if missing, wipe the schema,
 * apply migrations and seed. Refuses to touch anything whose name doesn't end in _test, _e2e or _perf.
 *
 *   DATABASE_URL=postgresql://…/food_bakery_erp_e2e tsx scripts/reset-test-db.ts
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = new URL(process.env.DATABASE_URL ?? "");
const dbName = url.pathname.slice(1);
if (!/_(test|e2e|perf)$/.test(dbName)) {
  console.error(`Refusing to reset "${dbName}": only databases ending in _test, _e2e or _perf`);
  process.exit(1);
}

const admin = new URL(url);
admin.pathname = "/postgres";
const adminClient = new pg.Client({ connectionString: admin.toString() });
await adminClient.connect();
const exists = await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
if (exists.rowCount === 0) await adminClient.query(`CREATE DATABASE "${dbName}"`);
await adminClient.end();

const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
await client.end();

const cwd = path.resolve(here, "..");
execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], { cwd, stdio: "ignore", env: process.env });
execFileSync("pnpm", ["exec", "tsx", "prisma/seed.ts"], { cwd, stdio: "ignore", env: process.env });
console.log(`Reset ${dbName}`);
