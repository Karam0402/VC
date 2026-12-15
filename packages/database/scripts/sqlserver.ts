/**
 * Small SQL Server helpers for the migration and test-reset scripts. They use the same ODBC
 * driver as the app (msnodesqlv8), so Windows authentication works without TCP/IP.
 */
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
import sqlModule from "mssql/msnodesqlv8.js";
import { toOdbcConnectionString } from "../src/mssql-adapter";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sql: any = sqlModule;

/** Reads `Database=` (or `Initial Catalog=`) from an ODBC connection string. */
export function databaseName(connectionString: string): string {
  const m = connectionString.match(/(?:^|;)\s*(?:database|initial catalog)\s*=\s*([^;]+)/i);
  if (!m) throw new Error("The connection string has no Database=…");
  return m[1]!.trim().replace(/^\{|\}$/g, "");
}

export function withDatabase(connectionString: string, database: string): string {
  if (/(?:^|;)\s*(?:database|initial catalog)\s*=/i.test(connectionString)) {
    return connectionString.replace(/((?:^|;)\s*(?:database|initial catalog)\s*=\s*)[^;]+/i, `$1${database}`);
  }
  return `${connectionString.replace(/;?\s*$/, ";")}Database=${database};`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function connect(connectionString: string): Promise<any> {
  const pool = new sql.ConnectionPool({ connectionString: toOdbcConnectionString(connectionString), options: { useUTC: true },
    // CREATE DATABASE and the first migration can take longer than the 15 s default.
    requestTimeout: 300_000,
  });
  await pool.connect();
  return pool;
}

const quoteName = (name: string) => `[${name.replace(/]/g, "]]")}]`;

/** Creates the database named in the connection string if it does not exist yet. */
export async function ensureDatabase(connectionString: string): Promise<void> {
  const name = databaseName(connectionString);
  const master = await connect(withDatabase(connectionString, "master"));
  try {
    await master.request().input("name", sql.NVarChar, name).query(`IF DB_ID(@name) IS NULL EXEC(N'CREATE DATABASE ${quoteName(name).replace(/'/g, "''")}')`);
    // SQL Server Express turns AUTO_CLOSE on for new databases, which makes connections slow and flaky.
    await master.request().query(`ALTER DATABASE ${quoteName(name)} SET AUTO_CLOSE OFF`);
  } finally {
    await master.close();
  }
}

/** Drops every table, view, trigger and procedure in the dbo schema (for throwaway test databases only). */
export async function wipeDatabase(connectionString: string): Promise<void> {
  const name = databaseName(connectionString);
  if (!/_(test|e2e|perf)$/i.test(name)) throw new Error(`Refusing to wipe "${name}": only databases ending in _test, _e2e or _perf`);
  const pool = await connect(connectionString);
  try {
    await pool.request().batch(`
      DECLARE @sql NVARCHAR(MAX) = N'';
      SELECT @sql += N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id)) + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' FROM sys.foreign_keys;
      EXEC sp_executesql @sql;
      SET @sql = N'';
      SELECT @sql += N'DROP VIEW ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';' FROM sys.views WHERE is_ms_shipped = 0;
      SELECT @sql += N'DROP PROCEDURE ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';' FROM sys.procedures WHERE is_ms_shipped = 0;
      SELECT @sql += N'DROP TABLE ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';' FROM sys.tables WHERE is_ms_shipped = 0;
      EXEC sp_executesql @sql;`);
  } finally {
    await pool.close();
  }
}

/**
 * Applies pending migrations from prisma/migrations, recording them in _prisma_migrations the
 * same way `prisma migrate deploy` does (so either tool can be used later).
 */
export async function deployMigrations(connectionString: string, migrationsDir: string, log = console.log): Promise<number> {
  const pool = await connect(connectionString);
  let applied = 0;
  try {
    await pool.request().batch(`
      IF OBJECT_ID(N'dbo._prisma_migrations') IS NULL
      CREATE TABLE [dbo].[_prisma_migrations] (
        [id] VARCHAR(36) NOT NULL PRIMARY KEY,
        [checksum] VARCHAR(64) NOT NULL,
        [finished_at] DATETIMEOFFSET NULL,
        [migration_name] NVARCHAR(250) NOT NULL,
        [logs] NVARCHAR(MAX) NULL,
        [rolled_back_at] DATETIMEOFFSET NULL,
        [started_at] DATETIMEOFFSET NOT NULL DEFAULT CURRENT_TIMESTAMP,
        [applied_steps_count] INT NOT NULL DEFAULT 0
      );`);
    const done = new Set<string>(
      (await pool.request().query("SELECT migration_name FROM dbo._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL"))
        .recordset.map((r: { migration_name: string }) => r.migration_name),
    );
    const names = fs
      .readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const name of names) {
      if (done.has(name)) continue;
      const script = fs.readFileSync(path.join(migrationsDir, name, "migration.sql"), "utf8");
      const checksum = createHash("sha256").update(script).digest("hex");
      const id = randomUUID();
      await pool.request().input("id", sql.VarChar, id).input("checksum", sql.VarChar, checksum).input("name", sql.NVarChar, name)
        .query("INSERT INTO dbo._prisma_migrations (id, checksum, migration_name) VALUES (@id, @checksum, @name)");
      try {
        await pool.request().batch(script);
      } catch (e) {
        await pool.request().input("id", sql.VarChar, id).input("logs", sql.NVarChar, String((e as Error).message))
          .query("UPDATE dbo._prisma_migrations SET logs = @logs WHERE id = @id");
        throw new Error(`Migration ${name} failed: ${(e as Error).message}`);
      }
      await pool.request().input("id", sql.VarChar, id)
        .query("UPDATE dbo._prisma_migrations SET finished_at = SYSDATETIMEOFFSET(), applied_steps_count = 1 WHERE id = @id");
      log(`Applied migration ${name}`);
      applied++;
    }
  } finally {
    await pool.close();
  }
  return applied;
}
