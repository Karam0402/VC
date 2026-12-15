import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Redis } from "ioredis";
import { deployMigrations, ensureDatabase, wipeDatabase } from "../../../packages/database/scripts/sqlserver";
import "./setup-env";

const here = path.dirname(fileURLToPath(import.meta.url));
const databasePackage = path.resolve(here, "../../../packages/database");

/** Rebuild the API test database (SQL Server) from migrations + seed, and empty the test Redis DB. */
export default async function setup(): Promise<void> {
  const url = process.env.DATABASE_URL!;
  await ensureDatabase(url);
  await wipeDatabase(url);
  await deployMigrations(url, path.join(databasePackage, "prisma/migrations"), () => {});

  execFileSync("pnpm", ["exec", "tsx", "prisma/seed.ts"], {
    cwd: databasePackage,
    env: {
      ...process.env,
      DATABASE_URL: url,
      SEED_OWNER_EMAIL: "owner@test.local",
      SEED_OWNER_PHONE: "+919000000001",
      SEED_OWNER_PASSWORD: "OwnerPass1",
    },
    stdio: "ignore",
    shell: process.platform === "win32",
  });

  const redis = new Redis(process.env.REDIS_URL!);
  await redis.flushdb();
  await redis.quit();
}
