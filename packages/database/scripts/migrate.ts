/**
 * Creates the database if needed and applies pending migrations (SQL Server).
 * Replaces `prisma migrate deploy`, which needs TCP/IP; this works over the local
 * shared-memory connection with Windows authentication.
 *
 *   pnpm db:deploy
 */
import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deployMigrations, ensureDatabase } from "./sqlserver";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

await ensureDatabase(url);
const n = await deployMigrations(url, path.resolve(here, "../prisma/migrations"));
console.log(n ? `${n} migration(s) applied` : "Database is up to date");
