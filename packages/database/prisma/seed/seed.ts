import { hash } from "@node-rs/argon2";
import { DEFAULT_ROLES, ALL_PERMISSIONS, permissionModule } from "@erp/shared-types";
import type { PrismaClient } from "../../src/generated/prisma/client";
import { CAKE_OPTIONS, CATEGORIES, DELIVERY_SLOTS, EXPENSE_CATEGORIES, TAX_RATES } from "./reference-data";

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export interface SeedOptions {
  owner?: { email: string; phone: string; password: string; fullName?: string };
  log?: (msg: string) => void;
}

/** Idempotent: safe to run on every deploy. Never overwrites admin edits to existing rows. */
export async function seed(prisma: PrismaClient, opts: SeedOptions = {}): Promise<void> {
  const log = opts.log ?? (() => {});

  // 1. Permissions and roles
  for (const code of ALL_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code },
      create: { code, module: permissionModule(code) },
      update: {},
    });
  }
  const permissionIds = new Map(
    (await prisma.permission.findMany({ select: { id: true, code: true } })).map((p) => [p.code, p.id]),
  );
  for (const def of DEFAULT_ROLES) {
    const existing = await prisma.role.findUnique({ where: { code: def.code } });
    if (existing) continue; // admin may have customised permissions; do not reset
    await prisma.role.create({
      data: {
        code: def.code,
        name: def.name,
        description: def.description,
        isSystem: true,
        rolePermissions: {
          create: def.permissions.map((code) => ({ permissionId: permissionIds.get(code)! })),
        },
      },
    });
  }
  // OWNER always holds every permission, including ones added in later releases.
  const owner = await prisma.role.findUniqueOrThrow({ where: { code: "OWNER" } });
  // (SQL Server has no skipDuplicates: insert only the links the owner role doesn't have yet.)
  const held = new Set((await prisma.rolePermission.findMany({ where: { roleId: owner.id }, select: { permissionId: true } })).map((r) => r.permissionId));
  const missing = [...permissionIds.values()].filter((permissionId) => !held.has(permissionId));
  if (missing.length) await prisma.rolePermission.createMany({ data: missing.map((permissionId) => ({ roleId: owner.id, permissionId })) });
  log(`roles: ${DEFAULT_ROLES.length}, permissions: ${ALL_PERMISSIONS.length}`);

  // 2. Business settings and the first branch
  if ((await prisma.businessSettings.count()) === 0) {
    await prisma.businessSettings.create({
      data: {
        businessName: process.env.SEED_BUSINESS_NAME ?? "My Food & Bakery",
        invoiceConfig: JSON.stringify({ prefix: "INV", paperSize: "80mm", showLogo: true }),
        notificationConfig: JSON.stringify({
          ORDER_PLACED: ["PUSH", "WHATSAPP"],
          ORDER_STATUS: ["PUSH"],
          PAYMENT_CONFIRMED: ["PUSH", "EMAIL"],
          LOW_STOCK: ["IN_APP", "EMAIL"],
          EXPIRY_ALERT: ["IN_APP"],
        }),
        paymentConfig: JSON.stringify({ methods: ["UPI", "CARD", "NET_BANKING", "CASH_ON_DELIVERY", "STORE"] }),
      },
    });
  }
  // Opening hours, delivery slots and the first till are only created with a brand-new branch, so
  // running the seed again after a release never brings back hours or slots the owner removed.
  const branchIsNew = !(await prisma.branch.findUnique({ where: { code: "MAIN" }, select: { id: true } }));
  const branch = await prisma.branch.upsert({
    where: { code: "MAIN" },
    create: {
      code: "MAIN",
      name: process.env.SEED_BRANCH_NAME ?? "Main Store",
      addressLine1: process.env.SEED_BRANCH_ADDRESS ?? "Update address in Settings",
      city: process.env.SEED_BRANCH_CITY ?? "Update city",
      state: process.env.SEED_BRANCH_STATE ?? "Update state",
      stateCode: process.env.SEED_BRANCH_STATE_CODE ?? "00",
      pincode: process.env.SEED_BRANCH_PINCODE ?? "000000",
    },
    update: {},
  });
  for (let day = 0; day <= 6 && branchIsNew; day++) {
    await prisma.businessHour.upsert({
      where: { branchId_dayOfWeek_opensAt: { branchId: branch.id, dayOfWeek: day, opensAt: "09:00" } },
      create: { branchId: branch.id, dayOfWeek: day, opensAt: "09:00", closesAt: "22:00" },
      update: {},
    });
  }
  for (const slot of branchIsNew ? DELIVERY_SLOTS : []) {
    await prisma.deliveryTimeSlot.upsert({
      where: { branchId_startsAt_endsAt: { branchId: branch.id, startsAt: slot.startsAt, endsAt: slot.endsAt } },
      create: { branchId: branch.id, ...slot },
      update: {},
    });
  }
  if (branchIsNew) await prisma.posTerminal.upsert({
    where: { branchId_code: { branchId: branch.id, code: "POS1" } },
    create: { branchId: branch.id, code: "POS1", name: "Counter 1", printerConfig: JSON.stringify({ paperWidthMm: 80 }) },
    update: {},
  });

  // 3. Tax rates, categories, cake options, expense categories
  for (const t of TAX_RATES) {
    await prisma.taxRate.upsert({ where: { name: t.name }, create: { name: t.name, rate: t.rate }, update: {} });
  }
  let order = 0;
  for (const c of CATEGORIES) {
    order += 10;
    await prisma.category.upsert({
      where: { slug: slugify(c.name) },
      create: { name: c.name, slug: slugify(c.name), catalogType: c.catalogType, displayOrder: order, showOnHome: true },
      update: {},
    });
  }
  order = 0;
  for (const o of CAKE_OPTIONS) {
    order += 10;
    await prisma.cakeOption.upsert({
      where: { type_name: { type: o.type, name: o.name } },
      create: { type: o.type, name: o.name, value: o.value ?? null, weightKg: o.weightKg ?? null, displayOrder: order },
      update: {},
    });
  }
  for (const name of EXPENSE_CATEGORIES) {
    await prisma.expenseCategory.upsert({ where: { name }, create: { name }, update: {} });
  }
  log(`categories: ${CATEGORIES.length}, cake options: ${CAKE_OPTIONS.length}`);

  // 4. First owner account (only when credentials are provided)
  if (opts.owner) {
    const { email, phone, password, fullName } = opts.owner;
    const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { phone }] } });
    if (!existing) {
      const user = await prisma.user.create({
        data: {
          type: "ADMIN",
          email,
          phone,
          fullName: fullName ?? "Owner",
          passwordHash: await hash(password),
          emailVerifiedAt: new Date(),
          phoneVerifiedAt: new Date(),
          userRoles: { create: { roleId: owner.id } },
        },
      });
      log(`owner account created: ${user.email}`);
    } else {
      log("owner account already exists; left unchanged");
    }
  }
}
