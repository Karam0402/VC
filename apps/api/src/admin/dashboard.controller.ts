import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { dashboardQuerySchema, type DashboardQuery } from "@erp/validation";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser, RequirePermissions } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { addDays, istDate, istStartOfDay } from "../commerce/time";

const ACTIVE = ["PLACED", "CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY"] as const;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

interface Totals {
  orders: number;
  gross: string;
  refunds: string;
  net: string;
  avgOrderValue: string;
  cancelled: number;
  newCustomers: number;
}

/**
 * Owner/manager overview. Online orders only for now; POS sales join in Phase 7.
 * Sales = orders placed in the period that weren't cancelled; refunds are subtracted for net.
 * Dates are IST calendar days.
 */
@ApiTags("admin: dashboard")
@Controller("admin/dashboard")
@RequirePermissions(PERMISSIONS.DASHBOARD_VIEW)
export class AdminDashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiZodQuery(dashboardQuerySchema)
  async overview(@CurrentUser() auth: AuthContext, @Query(new ZodPipe(dashboardQuerySchema)) q: DashboardQuery) {
    const to = q.to ?? istDate();
    const from = q.from ?? addDays(to, -6);
    const span = Math.min(daysBetween(from, to), 366);
    const start = istStartOfDay(from);
    const end = istStartOfDay(addDays(from, span));
    const prevStart = istStartOfDay(addDays(from, -span));
    const branch = auth.branchId ? Prisma.sql`AND o.branch_id = ${auth.branchId}::uuid` : Prisma.empty;
    const branchWhere = auth.branchId ? { branchId: auth.branchId } : {};

    const [current, previous, series, top, byPayment, byChannel, byFulfillment, active, recent] = await Promise.all([
      this.totals(start, end, branch),
      this.totals(prevStart, start, branch),
      this.prisma.$queryRaw<Array<{ day: string; orders: bigint; sales: Prisma.Decimal }>>`
        SELECT to_char(o.placed_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, count(*) AS orders, coalesce(sum(o.grand_total - o.amount_refunded), 0) AS sales
        FROM orders o WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND o.status <> 'CANCELLED' ${branch}
        GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ name: string; quantity: bigint; revenue: Prisma.Decimal }>>`
        SELECT i.product_name AS name, sum(i.quantity) AS quantity, sum(i.line_total) AS revenue
        FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND o.status <> 'CANCELLED' ${branch}
        GROUP BY i.product_name ORDER BY revenue DESC LIMIT 8`,
      this.groupSum("payment_provider", start, end, branch),
      this.groupSum("channel", start, end, branch),
      this.groupSum("fulfillment_type", start, end, branch),
      this.prisma.order.groupBy({ by: ["status"], where: { ...branchWhere, status: { in: [...ACTIVE, "PENDING_PAYMENT"] } }, _count: { _all: true } }),
      this.prisma.order.findMany({
        where: { ...branchWhere, status: { in: [...ACTIVE] } },
        orderBy: [{ scheduledFor: { sort: "asc", nulls: "first" } }, { placedAt: "asc" }],
        take: 8,
        select: { id: true, orderNumber: true, status: true, fulfillmentType: true, grandTotal: true, placedAt: true, scheduledFor: true, customer: { select: { fullName: true } } },
      }),
    ]);

    // Fill missing days so charts have a point for every day.
    const byDay = new Map(series.map((r) => [r.day, r]));
    const days = Array.from({ length: span }, (_, i) => {
      const day = addDays(from, i);
      const r = byDay.get(day);
      return { date: day, orders: Number(r?.orders ?? 0), sales: (r?.sales ?? new Prisma.Decimal(0)).toFixed(2) };
    });

    return {
      data: {
        range: { from, to: addDays(from, span - 1), days: span },
        totals: current,
        previous,
        series: days,
        topProducts: top.map((t) => ({ name: t.name, quantity: Number(t.quantity), revenue: t.revenue.toFixed(2) })),
        byPaymentMethod: byPayment,
        byChannel,
        byFulfillment,
        liveOrders: Object.fromEntries(active.map((a) => [a.status, a._count._all])),
        queue: recent.map((o) => ({ id: o.id, orderNumber: o.orderNumber, status: o.status, fulfillmentType: o.fulfillmentType, total: o.grandTotal.toFixed(2), customer: o.customer.fullName, placedAt: o.placedAt, scheduledFor: o.scheduledFor })),
        notes: ["Online orders only. Counter (POS) sales are added in Phase 7."],
      },
    };
  }

  private async totals(start: Date, end: Date, branch: Prisma.Sql): Promise<Totals> {
    const [row] = await this.prisma.$queryRaw<Array<{ orders: bigint; gross: Prisma.Decimal | null; refunds: Prisma.Decimal | null; cancelled: bigint }>>`
      SELECT count(*) FILTER (WHERE o.status <> 'CANCELLED') AS orders,
             sum(o.grand_total) FILTER (WHERE o.status <> 'CANCELLED') AS gross,
             sum(o.amount_refunded) FILTER (WHERE o.status <> 'CANCELLED') AS refunds,
             count(*) FILTER (WHERE o.status = 'CANCELLED') AS cancelled
      FROM orders o WHERE o.placed_at >= ${start} AND o.placed_at < ${end} ${branch}`;
    const newCustomers = await this.prisma.user.count({ where: { type: "CUSTOMER", createdAt: { gte: start, lt: end }, deletedAt: null } });
    const orders = Number(row?.orders ?? 0);
    const gross = row?.gross ?? new Prisma.Decimal(0);
    const refunds = row?.refunds ?? new Prisma.Decimal(0);
    const net = gross.minus(refunds);
    return {
      orders,
      gross: gross.toFixed(2),
      refunds: refunds.toFixed(2),
      net: net.toFixed(2),
      avgOrderValue: orders ? net.dividedBy(orders).toFixed(2) : "0.00",
      cancelled: Number(row?.cancelled ?? 0),
      newCustomers,
    };
  }

  private async groupSum(column: "payment_provider" | "channel" | "fulfillment_type", start: Date, end: Date, branch: Prisma.Sql) {
    const rows = await this.prisma.$queryRaw<Array<{ key: string | null; orders: bigint; sales: Prisma.Decimal }>>`
      SELECT ${Prisma.raw(`o.${column}::text`)} AS key, count(*) AS orders, coalesce(sum(o.grand_total - o.amount_refunded), 0) AS sales
      FROM orders o WHERE o.placed_at >= ${start} AND o.placed_at < ${end} AND o.status <> 'CANCELLED' ${branch}
      GROUP BY 1 ORDER BY sales DESC`;
    return rows.map((r) => ({ key: r.key ?? "UNKNOWN", orders: Number(r.orders), sales: r.sales.toFixed(2) }));
  }
}
