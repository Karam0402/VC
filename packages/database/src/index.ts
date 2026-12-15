import { jsonColumnsExtension } from "./json-extension";
import { PrismaMssqlOdbc } from "./mssql-adapter";
import { PrismaClient } from "./generated/prisma/client";

export * from "./generated/prisma/client";
export * from "./enums";
export { applyStockMovement, StockError } from "./stock-ledger";
export type { StockMovementInput, StockMovementResult } from "./stock-ledger";
export { PrismaMssqlOdbc, toOdbcConnectionString } from "./mssql-adapter";
export { fromJson, jsonColumnsExtension, toJson } from "./json-extension";

/** SQL Server driver adapter (ODBC, Windows authentication), for code that subclasses PrismaClient (NestJS PrismaService). */
export function createSqlServerAdapter(databaseUrl: string): PrismaMssqlOdbc {
  return new PrismaMssqlOdbc(databaseUrl);
}

/**
 * Adds the JSON-column handling (see json-extension.ts) to a client. The result is typed as a
 * plain PrismaClient so it can be passed anywhere a client or transaction client is expected.
 */
export function withJsonColumns<T extends PrismaClient>(client: T): T {
  return client.$extends(jsonColumnsExtension) as unknown as T;
}

/**
 * Create a Prisma client over the SQL Server driver adapter (Prisma 7).
 * The API creates exactly one instance per process (see apps/api PrismaService).
 */
export function createPrismaClient(databaseUrl = process.env.DATABASE_URL): PrismaClient {
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  return withJsonColumns(new PrismaClient({ adapter: new PrismaMssqlOdbc(databaseUrl) }));
}
