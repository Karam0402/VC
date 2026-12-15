/**
 * Rebuild a throwaway database (end-to-end tests): create it if missing, empty it,
 * apply migrations and seed. Refuses to touch anything whose name doesn't end in _test, _e2e or _perf.
 *
 *   DATABASE_URL='Driver=…;Server=localhost\SQLEXPRESS;Database=VelvetCrust_e2e;Trusted_Connection=yes;…' tsx scripts/reset-test-db.ts
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { databaseName, deployMigrations, ensureDatabase, wipeDatabase } from "./sqlserver";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL ?? "";
const dbName = databaseName(url);
if (!/_(test|e2e|perf)$/i.test(dbName)) {
  console.error(`Refusing to reset "${dbName}": only databases ending in _test, _e2e or _perf`);
  process.exit(1);
}

await ensureDatabase(url);
await wipeDatabase(url);
await deployMigrations(url, path.resolve(here, "../prisma/migrations"), () => {});

const cwd = path.resolve(here, "..");
execFileSync("pnpm", ["exec", "tsx", "prisma/seed.ts"], { cwd, stdio: "ignore", env: process.env, shell: process.platform === "win32" });
console.log(`Reset ${dbName}`);
