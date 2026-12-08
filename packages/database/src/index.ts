import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export * from "./generated/prisma/client";
export { applyStockMovement, StockError } from "./stock-ledger";
export type { StockMovementInput, StockMovementResult } from "./stock-ledger";

/** node-postgres driver adapter, for code that subclasses PrismaClient (NestJS PrismaService). */
export function createPgAdapter(databaseUrl: string): PrismaPg {
  return new PrismaPg({ connectionString: databaseUrl });
}

/**
 * Create a Prisma client over the node-postgres driver adapter (Prisma 7).
 * The API creates exactly one instance per process (see apps/api PrismaService).
 */
export function createPrismaClient(databaseUrl = process.env.DATABASE_URL): PrismaClient {
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}
