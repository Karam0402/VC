import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { customerQuerySchema, customerStatusSchema, loyaltyAdjustSchema } from "@erp/validation";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuthStateService } from "../auth/auth-state.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";

type Row = { id: string; full_name: string | null; phone: string | null; email: string | null; status: string; loyalty_balance: number; created_at: Date; last_login_at: Date | null; orders: bigint; spent: Prisma.Decimal | null; last_order_at: Date | null };

/** Customer list, profile and support actions (reward point adjustments, blocking). */
@ApiTags("admin: customers")
@Controller("admin/customers")
export class AdminCustomersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authState: AuthStateService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CUSTOMERS_VIEW)
  @ApiZodQuery(customerQuerySchema)
  async list(@Query(new ZodPipe(customerQuerySchema)) q: z.infer<typeof customerQuerySchema>) {
    const term = q.q ? `%${q.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    const where = Prisma.sql`u.type = 'CUSTOMER' AND u.deleted_at IS NULL
      ${q.status ? Prisma.sql`AND u.status = ${q.status}` : Prisma.empty}
      ${term ? Prisma.sql`AND (u.full_name LIKE ${term} ESCAPE '\\' OR u.phone LIKE ${term} ESCAPE '\\' OR u.email LIKE ${term} ESCAPE '\\')` : Prisma.empty}`;
    const order =
      q.sort === "spent" ? Prisma.sql`CASE WHEN x.spent IS NULL THEN 1 ELSE 0 END, x.spent DESC` : q.sort === "orders" ? Prisma.sql`x.orders DESC` : Prisma.sql`x.created_at DESC`;
    const [rows, count] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`
        SELECT x.* FROM (
          SELECT u.id, u.full_name, u.phone, u.email, u.status, u.loyalty_balance, u.created_at, u.last_login_at,
                 SUM(CASE WHEN o.status <> 'CANCELLED' AND o.placed_at IS NOT NULL THEN 1 ELSE 0 END) AS orders,
                 SUM(CASE WHEN o.status <> 'CANCELLED' AND o.placed_at IS NOT NULL THEN o.grand_total - o.amount_refunded END) AS spent,
                 MAX(o.placed_at) AS last_order_at
          FROM users u LEFT JOIN orders o ON o.customer_id = u.id
          WHERE ${where}
          GROUP BY u.id, u.full_name, u.phone, u.email, u.status, u.loyalty_balance, u.created_at, u.last_login_at
        ) x
        ORDER BY ${order}, x.id
        OFFSET ${(q.page - 1) * q.pageSize} ROWS FETCH NEXT ${q.pageSize} ROWS ONLY`,
      this.prisma.$queryRaw<[{ n: bigint }]>`SELECT count(*) AS n FROM users u WHERE ${where}`,
    ]);
    return {
      data: rows.map((r) => ({ id: r.id, fullName: r.full_name, phone: r.phone, email: r.email, status: r.status, loyaltyBalance: r.loyalty_balance, orders: Number(r.orders), spent: (r.spent ?? new Prisma.Decimal(0)).toFixed(2), lastOrderAt: r.last_order_at, joinedAt: r.created_at, lastLoginAt: r.last_login_at })),
      meta: pageMeta(q.page, q.pageSize, Number(count[0].n)),
    };
  }

  @Get(":id")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_VIEW)
  async detail(@Param("id", ParseUUIDPipe) id: string) {
    const u = await this.prisma.user.findFirst({
      where: { id, type: "CUSTOMER", deletedAt: null },
      include: {
        addresses: { where: { deletedAt: null }, orderBy: { isDefault: "desc" } },
        loyaltyTransactions: { orderBy: { createdAt: "desc" }, take: 20 },
        referredBy: { select: { id: true, fullName: true } },
        _count: { select: { referrals: true } },
      },
    });
    if (!u) throw AppException.notFound("Customer");
    const [orders, stats] = await Promise.all([
      this.prisma.order.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, orderNumber: true, status: true, paymentStatus: true, fulfillmentType: true, grandTotal: true, createdAt: true } }),
      this.prisma.order.aggregate({ where: { customerId: id, status: { not: "CANCELLED" }, placedAt: { not: null } }, _count: { _all: true }, _sum: { grandTotal: true, amountRefunded: true } }),
    ]);
    const spent = (stats._sum.grandTotal ?? new Prisma.Decimal(0)).minus(stats._sum.amountRefunded ?? 0);
    return {
      data: {
        id: u.id,
        fullName: u.fullName,
        phone: u.phone,
        email: u.email,
        status: u.status,
        dateOfBirth: u.dateOfBirth,
        anniversaryDate: u.anniversaryDate,
        joinedAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        referralCode: u.referralCode,
        referredBy: u.referredBy,
        referrals: u._count.referrals,
        loyaltyBalance: u.loyaltyBalance,
        stats: { orders: stats._count._all, spent: spent.toFixed(2), avgOrderValue: stats._count._all ? spent.dividedBy(stats._count._all).toFixed(2) : "0.00" },
        addresses: u.addresses.map((a) => ({ id: a.id, label: a.label, recipientName: a.recipientName, phone: a.phone, line: [a.addressLine1, a.addressLine2, a.landmark, a.city, a.state, a.pincode].filter(Boolean).join(", "), isDefault: a.isDefault })),
        orders: orders.map((o) => ({ ...o, grandTotal: undefined, total: o.grandTotal.toFixed(2) })),
        loyalty: u.loyaltyTransactions.map((t) => ({ id: t.id, type: t.type, points: t.points, balanceAfter: t.balanceAfter, note: t.note, createdAt: t.createdAt })),
      },
    };
  }

  /** Goodwill credit or correction. A debit can't take the balance below zero. */
  @Post(":id/loyalty")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.CUSTOMERS_MANAGE)
  @ApiZodBody(loyaltyAdjustSchema)
  async adjustPoints(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(loyaltyAdjustSchema)) body: z.infer<typeof loyaltyAdjustSchema>) {
    const balance = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ loyalty_balance: number }[]>`
        UPDATE users SET loyalty_balance = loyalty_balance + ${body.points}
        OUTPUT inserted.loyalty_balance
        WHERE id = ${id} AND type = 'CUSTOMER' AND deleted_at IS NULL AND loyalty_balance + ${body.points} >= 0`;
      if (!rows[0]) {
        const exists = await tx.user.count({ where: { id, type: "CUSTOMER", deletedAt: null } });
        if (!exists) throw AppException.notFound("Customer");
        throw new AppException("LOYALTY_BALANCE", "That would take the balance below zero");
      }
      await tx.loyaltyTransaction.create({ data: { userId: id, type: "ADJUST", points: body.points, balanceAfter: rows[0].loyalty_balance, referenceType: "MANUAL", note: body.note } });
      await this.audit.log({ actorId: auth.userId, action: "customer.loyalty_adjust", entityType: "user", entityId: id, after: { points: body.points, note: body.note } }, tx);
      return rows[0].loyalty_balance;
    });
    return { data: { loyaltyBalance: balance } };
  }

  /** Block stops sign-in and ends every session at once; unblock restores access. */
  @Patch(":id/status")
  @RequirePermissions(PERMISSIONS.CUSTOMERS_MANAGE)
  @ApiZodBody(customerStatusSchema)
  async setStatus(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Body(new ZodPipe(customerStatusSchema)) body: z.infer<typeof customerStatusSchema>) {
    const n = await this.prisma.user.updateMany({ where: { id, type: "CUSTOMER", deletedAt: null }, data: { status: body.status } });
    if (!n.count) throw AppException.notFound("Customer");
    if (body.status !== "ACTIVE") await this.prisma.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.authState.invalidateUser(id);
    await this.audit.log({ actorId: auth.userId, action: "customer.status", entityType: "user", entityId: id, after: body });
    return this.detail(id);
  }
}
