import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ALL_PERMISSIONS } from "@erp/shared-types";
import type { PrismaClient } from "../src/index";
import { seed } from "../prisma/seed/seed";
import { seededClient } from "./helpers";

let prisma: PrismaClient;
beforeAll(async () => {
  prisma = await seededClient();
});
afterAll(() => prisma.$disconnect());

describe("seed", () => {
  it("is idempotent", async () => {
    const before = await Promise.all([prisma.role.count(), prisma.category.count(), prisma.cakeOption.count(), prisma.user.count()]);
    await seed(prisma, { owner: { email: "owner@test.local", phone: "+919000000001", password: "Strong123" } });
    const after = await Promise.all([prisma.role.count(), prisma.category.count(), prisma.cakeOption.count(), prisma.user.count()]);
    expect(after).toEqual(before);
  });

  it("gives the owner every permission", async () => {
    const owner = await prisma.user.findFirstOrThrow({
      where: { email: "owner@test.local" },
      include: { userRoles: { include: { role: { include: { rolePermissions: { include: { permission: true } } } } } } },
    });
    const codes = new Set(owner.userRoles.flatMap((ur) => ur.role.rolePermissions.map((rp) => rp.permission.code)));
    expect([...codes].sort()).toEqual([...ALL_PERMISSIONS].sort());
    expect(owner.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("seeds the food and bakery categories from the brief", async () => {
    expect(await prisma.category.count({ where: { catalogType: "FOOD" } })).toBe(10);
    expect(await prisma.category.count({ where: { catalogType: "BAKERY" } })).toBe(11);
  });

  it("creates no sample products, orders or customers", async () => {
    const fresh = await prisma.product.count({ where: { slug: { in: ["pizza", "birthday-cakes"] } } });
    expect(fresh).toBe(0);
    expect(await prisma.order.count()).toBe(0);
  });
});
