import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Redis } from "ioredis";
import { Client } from "pg";
import "./setup-env";

const here = path.dirname(fileURLToPath(import.meta.url));
const databasePackage = path.resolve(here, "../../../packages/database");

/** Rebuild the API test database from migrations + seed, and empty the test Redis DB. */
export default async function setup(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL!);
  const dbName = url.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const adminClient = new Client({ connectionString: admin.toString() });
  await adminClient.connect();
  const exists = await adminClient.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
  if (exists.rowCount === 0) await adminClient.query(`CREATE DATABASE "${dbName}"`);
  await adminClient.end();

  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  await client.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;");
  await client.end();

  const env = { ...process.env, DATABASE_URL: url.toString() };
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], { cwd: databasePackage, env, stdio: "ignore" });
  execFileSync(
    "pnpm",
    ["exec", "tsx", "prisma/seed.ts"],
    {
      cwd: databasePackage,
      env: { ...env, SEED_OWNER_EMAIL: "owner@test.local", SEED_OWNER_PHONE: "+919000000001", SEED_OWNER_PASSWORD: "OwnerPass1" },
      stdio: "ignore",
    },
  );

  const redis = new Redis(process.env.REDIS_URL!);
  await redis.flushdb();
  await redis.quit();
}
