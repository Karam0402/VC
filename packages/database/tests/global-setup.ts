import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deployMigrations, ensureDatabase, wipeDatabase } from "../scripts/sqlserver";

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Integration tests run against a real, disposable SQL Server database
 * (TEST_DATABASE_URL, name ending in _test). It is emptied and every migration is replayed,
 * which also proves the migrations apply cleanly from zero.
 */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL must be set for database tests");
  if (url === process.env.DATABASE_URL) throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");

  await ensureDatabase(url);
  await wipeDatabase(url);
  await deployMigrations(url, path.resolve(here, "../prisma/migrations"), () => {});
}
