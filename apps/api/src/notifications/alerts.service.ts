import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { fromJson, Prisma, toJson } from "@erp/database";
import { PERMISSIONS, type PermissionCode } from "@erp/shared-types";
import { MAIL_PROVIDER, type MailProvider } from "../auth/providers/mail.provider";
import { PrismaService } from "../common/prisma.service";
import { RedisService } from "../common/redis";
import { ENV, type Env } from "../config/env";
import { istDate, istStartOfDay } from "../commerce/time";
import { ReportsService } from "../reports/reports.service";

export interface AlertSettings {
  lowStock: boolean;
  expiry: boolean;
  production: boolean;
  dailySummary: boolean;
  emailTo: string[];
}
export const DEFAULT_ALERTS: AlertSettings = { lowStock: true, expiry: true, production: true, dailySummary: true, emailTo: [] };

export interface AlertRun {
  lowStock: number;
  expiry: number;
  production: number;
  dailySummary: number;
}

const rupees = (v: string | number | null) => `Rs. ${Number(v ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const list = (names: string[], max = 5) => (names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", "));

/**
 * Staff alerts: low stock, expiring batches, today's production plan and an end-of-day sales summary.
 * Each alert goes to the in-app inbox of the staff whose role covers it (in that branch), and by email to
 * the addresses in the alert settings. Every alert is sent once: a re-run only reports what is new.
 */
@Injectable()
export class AlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Alerts");
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(MAIL_PROVIDER) private readonly mail: MailProvider,
    private readonly prisma: PrismaService,
    private readonly reports: ReportsService,
    private readonly redis: RedisService,
  ) {}

  onModuleInit() {
    if (!this.env.JOBS_ENABLED) return;
    this.timer = setInterval(() => void this.scheduled().catch((e) => this.logger.error(`Alert run failed: ${(e as Error).message}`)), 5 * 60_000);
    this.timer.unref();
  }

  /** With several API containers, only the one that takes the lock runs the alerts this time. */
  private async scheduled(): Promise<void> {
    const lock = await this.redis.set("lock:jobs:alerts", "1", "EX", 240, "NX");
    if (lock !== "OK") return;
    await this.run();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async settings(): Promise<AlertSettings> {
    const s = await this.prisma.businessSettings.findFirst({ select: { notificationConfig: true } });
    const saved = ((s?.notificationConfig ?? {}) as { alerts?: Partial<AlertSettings> }).alerts ?? {};
    return { ...DEFAULT_ALERTS, ...saved };
  }

  async saveSettings(patch: Partial<AlertSettings>): Promise<AlertSettings> {
    const s = await this.prisma.businessSettings.findFirstOrThrow({ select: { id: true, notificationConfig: true } });
    const config = fromJson<Record<string, unknown>>(s.notificationConfig, {});
    const alerts = { ...DEFAULT_ALERTS, ...((config.alerts ?? {}) as Partial<AlertSettings>), ...patch };
    await this.prisma.businessSettings.update({ where: { id: s.id }, data: { notificationConfig: toJson({ ...config, alerts }) } });
    return alerts;
  }

  /** Run every enabled alert now. `now` is injectable for tests. */
  async run(now = new Date()): Promise<AlertRun> {
    if (this.running) return { lowStock: 0, expiry: 0, production: 0, dailySummary: 0 };
    this.running = true;
    try {
      const s = await this.settings();
      const out: AlertRun = { lowStock: 0, expiry: 0, production: 0, dailySummary: 0 };
      const branches = await this.prisma.branch.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true } });
      for (const b of branches) {
        if (s.lowStock) out.lowStock += await this.lowStock(b, s, now);
        if (s.expiry) out.expiry += await this.expiry(b, s, now);
        if (s.production) out.production += await this.production(b, s, now);
      }
      if (s.dailySummary) out.dailySummary = await this.dailySummary(s, now);
      return out;
    } finally {
      this.running = false;
    }
  }

  // ------------------------------------------------------------------ alerts

  private async lowStock(branch: { id: string; name: string }, s: AlertSettings, now: Date): Promise<number> {
    const low = await this.prisma.$queryRaw<Array<{ id: string; name: string; unit: string; available: Prisma.Decimal }>>`
      SELECT ii.id, ii.name, ii.unit AS unit, sl.quantity_on_hand - sl.quantity_reserved AS available
      FROM stock_levels sl JOIN inventory_items ii ON ii.id = sl.inventory_item_id
      WHERE sl.branch_id = ${branch.id} AND ii.deleted_at IS NULL AND ii.is_active = 1 AND ii.reorder_level > 0
        AND sl.quantity_on_hand - sl.quantity_reserved <= ii.reorder_level
      ORDER BY ii.name`;
    // Each item once a day per branch.
    const fresh = await this.unseen("LOW_STOCK", branch.id, "itemIds", low.map((r) => r.id), istStartOfDay(istDate(now)));
    const items = low.filter((r) => fresh.has(r.id));
    if (!items.length) return 0;
    const names = items.map((r) => `${r.name} (${Number(r.available)} ${r.unit.toLowerCase()} left)`);
    const title = items.length === 1 ? `${items[0]!.name} is running low` : `${items.length} items are running low`;
    const body = `${branch.name}: ${list(names)}. Time to reorder.`;
    return this.send("LOW_STOCK", branch.id, [PERMISSIONS.INVENTORY_ADJUST, PERMISSIONS.PURCHASES_MANAGE], title, body, { branchId: branch.id, itemIds: items.map((r) => r.id), link: "/inventory?filter=low" }, s);
  }

  private async expiry(branch: { id: string; name: string }, s: AlertSettings, now: Date): Promise<number> {
    const due = await this.prisma.$queryRaw<Array<{ id: string; name: string; batch: string; expires_at: Date; qty: Prisma.Decimal; unit: string }>>`
      SELECT sb.id, ii.name, sb.batch_number AS batch, sb.expires_at, sb.quantity_remaining AS qty, ii.unit AS unit
      FROM stock_batches sb JOIN inventory_items ii ON ii.id = sb.inventory_item_id
      WHERE sb.branch_id = ${branch.id} AND sb.quantity_remaining > 0 AND sb.is_quarantined = 0 AND sb.expires_at IS NOT NULL
        AND sb.expires_at <= DATEADD(hour, ii.near_expiry_hours, CAST(${now} AS DATETIME2))
      ORDER BY sb.expires_at`;
    // Each batch once.
    const fresh = await this.unseen("EXPIRY_ALERT", branch.id, "batchIds", due.map((r) => r.id), new Date(now.getTime() - 30 * 86_400_000));
    const batches = due.filter((r) => fresh.has(r.id));
    if (!batches.length) return 0;
    const expired = batches.filter((r) => r.expires_at <= now).length;
    const names = batches.map((r) => `${r.name} batch ${r.batch} (${Number(r.qty)} ${r.unit.toLowerCase()})`);
    const title = expired ? `${expired} batch${expired === 1 ? " has" : "es have"} expired` : `${batches.length} batch${batches.length === 1 ? " expires" : "es expire"} soon`;
    const body = `${branch.name}: ${list(names)}. Sell first or write off.`;
    return this.send("EXPIRY_ALERT", branch.id, [PERMISSIONS.INVENTORY_WASTAGE, PERMISSIONS.INVENTORY_ADJUST], title, body, { branchId: branch.id, batchIds: batches.map((r) => r.id), link: "/inventory/expiring" }, s);
  }

  /** From 6 AM: what the kitchen is to make today, once a day. */
  private async production(branch: { id: string; name: string }, s: AlertSettings, now: Date): Promise<number> {
    const today = istDate(now);
    if (now < new Date(`${today}T06:00:00+05:30`)) return 0;
    if (await this.sentToday("PRODUCTION_REMINDER", branch.id, today)) return 0;
    const planned = await this.prisma.productionOrder.findMany({
      where: { branchId: branch.id, scheduledDate: new Date(`${today}T00:00:00Z`), status: "PLANNED" },
      select: { productionNumber: true, assignedTo: { select: { userId: true } }, items: { select: { plannedQuantity: true, productVariant: { select: { name: true, product: { select: { name: true } } } } } } },
    });
    if (!planned.length) return 0;
    const lines = planned.flatMap((o) => o.items.map((i) => `${Number(i.plannedQuantity)} × ${i.productVariant.product.name}${i.productVariant.name && i.productVariant.name !== "Regular" ? ` ${i.productVariant.name}` : ""}`));
    const title = `${planned.length} production batch${planned.length === 1 ? "" : "es"} planned today`;
    const body = `${branch.name}: ${list(lines, 6)}.`;
    const extra = planned.map((o) => o.assignedTo?.userId).filter((x): x is string => !!x);
    return this.send("PRODUCTION_REMINDER", branch.id, [PERMISSIONS.PRODUCTION_MANAGE], title, body, { branchId: branch.id, date: today, link: "/production" }, s, extra);
  }

  /** From 9:30 PM: the day's sales for the whole business, once a day. */
  private async dailySummary(s: AlertSettings, now: Date): Promise<number> {
    const today = istDate(now);
    if (now < new Date(`${today}T21:30:00+05:30`)) return 0;
    if (await this.sentToday("DAILY_SUMMARY", null, today)) return 0;
    const r = await this.reports.build("sales", { branchId: null }, { from: today, to: today, groupBy: "day" });
    const v = (label: string) => r.summary.find((x) => x.label === label)?.value ?? 0;
    const title = `Today's sales: ${rupees(v("Net sales") as string)}`;
    const body = `${v("Orders and bills")} orders and bills, average ${rupees(v("Average bill") as string)}. Refunds ${rupees(v("Refunds") as string)}, GST collected ${rupees(v("GST collected") as string)}.`;
    return this.send("DAILY_SUMMARY", null, [PERMISSIONS.REPORTS_FINANCIAL], title, body, { date: today, link: `/reports?key=sales&from=${today}&to=${today}` }, s);
  }

  // ------------------------------------------------------------------ helpers

  /** Ids not yet alerted for this branch since `since`. */
  private async unseen(type: string, branchId: string, field: string, ids: string[], since: Date): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const seen = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT j.value AS id FROM notifications n CROSS APPLY OPENJSON(JSON_QUERY(n.data, CONCAT('$.', ${field}))) j
      WHERE n.type = ${type} AND JSON_VALUE(n.data, '$.branchId') = ${branchId} AND n.created_at >= ${since}`;
    const done = new Set(seen.map((r) => r.id));
    return new Set(ids.filter((id) => !done.has(id)));
  }

  private async sentToday(type: string, branchId: string | null, date: string): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<Array<{ n: bigint }>>`
      SELECT COUNT(*) AS n FROM notifications WHERE type = ${type} AND JSON_VALUE(data, '$.date') = ${date}
        AND ${branchId ? Prisma.sql`JSON_VALUE(data, '$.branchId') = ${branchId}` : Prisma.sql`JSON_PATH_EXISTS(data, '$.branchId') = 0`}`;
    return Number(rows[0]?.n ?? 0) > 0;
  }

  /** Active staff holding any of the permissions in this branch (or business-wide). */
  private async recipients(branchId: string | null, permissions: PermissionCode[]): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT DISTINCT u.id FROM users u
      JOIN user_roles ur ON ur.user_id = u.id JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN permissions p ON p.id = rp.permission_id
      WHERE p.code IN (${Prisma.join(permissions)}) AND u.status = 'ACTIVE' AND u.deleted_at IS NULL AND u.type IN ('STAFF', 'ADMIN')
        ${branchId ? Prisma.sql`AND (ur.branch_id IS NULL OR ur.branch_id = ${branchId})` : Prisma.empty}`;
    return rows.map((r) => r.id);
  }

  private async send(type: string, branchId: string | null, permissions: PermissionCode[], title: string, body: string, data: Record<string, unknown>, s: AlertSettings, extra: string[] = []): Promise<number> {
    const users = [...new Set([...(await this.recipients(branchId, permissions)), ...extra])];
    const json = toJson(data);
    // A record even with nobody to tell, so the same alert isn't recomputed and sent later.
    if (users.length) await this.prisma.notification.createMany({ data: users.map((userId) => ({ userId, channel: "IN_APP" as const, type, title, body, data: json, status: "SENT" as const, sentAt: new Date() })) });
    else await this.prisma.notification.create({ data: { userId: null, audience: "STAFF", channel: "IN_APP", type, title, body, data: json, status: "SENT", sentAt: new Date() } });
    for (const to of s.emailTo) {
      const row = await this.prisma.notification.create({ data: { userId: null, audience: to, channel: "EMAIL", type, title, body, data: json, status: "QUEUED" } });
      try {
        await this.mail.send({ to, subject: title, text: `${body}\n\nOpen the admin app for details.` });
        await this.prisma.notification.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date() } });
      } catch (e) {
        await this.prisma.notification.update({ where: { id: row.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500) } });
      }
    }
    return 1;
  }
}
