import { createPrismaClient, type PrismaClient } from "../src/index";
import { seed } from "../prisma/seed/seed";

export function testClient(): PrismaClient {
  return createPrismaClient(process.env.TEST_DATABASE_URL);
}

export async function seededClient(): Promise<PrismaClient> {
  const prisma = testClient();
  await seed(prisma, { owner: { email: "owner@test.local", phone: "+919000000001", password: "Strong123" } });
  return prisma;
}

let counter = 0;
export function unique(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

/** Creates a stock-tracked raw material and returns ids. */
export async function makeInventoryItem(prisma: PrismaClient) {
  const branch = await prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } });
  const item = await prisma.inventoryItem.create({
    data: { kind: "RAW_MATERIAL", name: "Maida", sku: unique("RM"), unit: "KILOGRAM", reorderLevel: "5" },
  });
  return { branchId: branch.id, inventoryItemId: item.id };
}
