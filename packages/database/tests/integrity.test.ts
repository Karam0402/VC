import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../src/index";
import { seededClient, unique } from "./helpers";

let prisma: PrismaClient;
let branchId: string;
beforeAll(async () => {
  prisma = await seededClient();
  branchId = (await prisma.branch.findUniqueOrThrow({ where: { code: "MAIN" } })).id;
});
afterAll(() => prisma.$disconnect());

async function makeStaff() {
  const user = await prisma.user.create({ data: { type: "STAFF", phone: `+9180${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}` } });
  return prisma.staffProfile.create({
    data: { userId: user.id, branchId, employeeCode: unique("E").slice(0, 16), designation: "Cashier" },
  });
}

describe("database-level business rules", () => {
  it("treats emails case-insensitively (collation)", async () => {
    await prisma.user.create({ data: { email: "Priya@Example.com" } });
    await expect(prisma.user.create({ data: { email: "priya@example.COM" } })).rejects.toThrow();
  });

  it("treats coupon codes case-insensitively", async () => {
    const base = { title: "x", discountType: "FIXED" as const, discountValue: "50", startsAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000) };
    await prisma.coupon.create({ data: { ...base, code: "DIWALI50" } });
    await expect(prisma.coupon.create({ data: { ...base, code: "diwali50" } })).rejects.toThrow();
  });

  it("rejects percentage coupons above 100%", async () => {
    await expect(
      prisma.coupon.create({
        data: { code: unique("BAD"), title: "x", discountType: "PERCENTAGE", discountValue: "150", startsAt: new Date(), expiresAt: new Date(Date.now() + 1000) },
      }),
    ).rejects.toThrow();
  });

  it("allows only one open POS session per terminal", async () => {
    const terminal = await prisma.posTerminal.findFirstOrThrow({ where: { branchId } });
    const staff = await makeStaff();
    await prisma.posSession.create({ data: { branchId, terminalId: terminal.id, openedById: staff.id, openingCash: "2000" } });
    await expect(
      prisma.posSession.create({ data: { branchId, terminalId: terminal.id, openedById: staff.id, openingCash: "500" } }),
    ).rejects.toThrow();
  });

  it("prevents assigning the same global role twice", async () => {
    const user = await prisma.user.create({ data: { email: `${unique("u")}@x.in` } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "CASHIER" } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await expect(prisma.userRole.create({ data: { userId: user.id, roleId: role.id } })).rejects.toThrow();
  });

  it("allows only one default address per customer", async () => {
    const user = await prisma.user.create({ data: { email: `${unique("c")}@x.in` } });
    const addr = { userId: user.id, recipientName: "A", phone: "+919876543210", addressLine1: "1", city: "Pune", state: "MH", pincode: "411001", isDefault: true };
    await prisma.customerAddress.create({ data: addr });
    await expect(prisma.customerAddress.create({ data: addr })).rejects.toThrow();
  });

  it("requires selling price <= MRP", async () => {
    const category = await prisma.category.findFirstOrThrow();
    await expect(
      prisma.product.create({
        data: {
          name: "Test", slug: unique("p"), categoryId: category.id, catalogType: "BAKERY",
          variants: { create: { name: "1 kg", sku: unique("SKU"), mrp: "500", sellingPrice: "600" } },
        },
      }),
    ).rejects.toThrow();
  });

  it("requires an invoice to reference exactly one source document", async () => {
    await expect(
      prisma.invoice.create({
        data: {
          branchId, invoiceNumber: unique("INV").slice(0, 24), type: "POS_SALE", placeOfSupply: "27",
          taxableAmount: "100", cgstAmount: "2.5", sgstAmount: "2.5", igstAmount: "0", totalAmount: "105",
        },
      }),
    ).rejects.toThrow(/invoices_one_source/);
  });

  it("rejects review ratings outside 1..5", async () => {
    const user = await prisma.user.create({ data: { email: `${unique("r")}@x.in` } });
    const category = await prisma.category.findFirstOrThrow();
    const product = await prisma.product.create({ data: { name: "P", slug: unique("p"), categoryId: category.id, catalogType: "FOOD" } });
    await expect(prisma.customerReview.create({ data: { userId: user.id, productId: product.id, rating: 6 } })).rejects.toThrow();
  });
});
