import { Body, Controller, Get, HttpCode, HttpStatus, Logger, Param, ParseUUIDPipe, Post, Put, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import { alertSettingsSchema, broadcastSchema, pagination } from "@erp/validation";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { AuthContext } from "../auth/auth-context";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { pageMeta } from "../common/format";
import { PrismaService } from "../common/prisma.service";
import { ApiZodBody, ApiZodQuery } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { istDate } from "../commerce/time";
import { AlertsService } from "./alerts.service";
import { NotificationService } from "./notification.service";

type Audience = z.infer<typeof broadcastSchema>["audience"];
const AUDIENCE: Record<Audience, string> = {
  ALL_CUSTOMERS: "All customers",
  ORDERED_LAST_30_DAYS: "Bought in the last 30 days",
  NOT_ORDERED_60_DAYS: "Haven't bought in 60 days",
  BIRTHDAY_THIS_MONTH: "Birthday this month",
};

/** Notification centre for managers: staff alert settings and announcements to customers. */
@ApiTags("notifications")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.NOTIFICATIONS_MANAGE)
@Controller("notifications")
export class NotificationsController {
  private readonly logger = new Logger("Broadcast");

  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
  ) {}

  @Get("settings")
  async settings() {
    return { data: { ...(await this.alerts.settings()), pushEnabled: this.notify.pushEnabled } };
  }

  @Put("settings")
  @ApiZodBody(alertSettingsSchema)
  async save(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(alertSettingsSchema)) b: z.infer<typeof alertSettingsSchema>) {
    const before = await this.alerts.settings();
    const after = await this.alerts.saveSettings(b);
    await this.audit.log({ actorId: auth.userId, action: "notifications.settings", entityType: "business_settings", before, after });
    return { data: { ...after, pushEnabled: this.notify.pushEnabled } };
  }

  /** Check for alerts now instead of waiting for the next five-minute run. */
  @Post("alerts/run")
  async run() {
    return { data: await this.alerts.run() };
  }

  /** How many customers an announcement would reach, before sending it. */
  @Get("audience/:audience")
  async audienceSize(@Param("audience") audience: string) {
    if (!(audience in AUDIENCE)) throw AppException.notFound("Audience");
    const [r] = await this.prisma.$queryRaw<Array<{ customers: bigint; with_app: bigint }>>`
      SELECT COUNT(*) AS customers, COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM device_tokens d WHERE d.user_id = u.id)) AS with_app
      FROM users u WHERE ${this.audience(audience as Audience)}`;
    return { data: { audience, label: AUDIENCE[audience as Audience], customers: Number(r?.customers ?? 0), withApp: Number(r?.with_app ?? 0) } };
  }

  @Post("broadcast")
  @ApiZodBody(broadcastSchema)
  async broadcast(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(broadcastSchema)) b: z.infer<typeof broadcastSchema>) {
    if (b.channels.includes("PUSH") && !this.notify.pushEnabled) throw new AppException("PUSH_NOT_CONFIGURED", "Phone notifications aren't set up yet. Send to the in-app inbox only, or add the Firebase key first.", 422);
    const who = this.audience(b.audience);
    const broadcastId = randomUUID();
    const data = { broadcastId, audience: b.audience, ...(b.link ? { link: b.link } : {}) };
    // One statement for the whole audience: no row-by-row inserts and no huge parameter lists.
    const recipients = b.channels.includes("IN_APP")
      ? await this.prisma.$executeRaw`
          INSERT INTO notifications (id, user_id, channel, type, title, body, data, status, sent_at, created_at)
          SELECT gen_random_uuid(), u.id, 'IN_APP', 'PROMOTION', ${b.title}, ${b.body}, ${JSON.stringify(data)}::jsonb, 'SENT', now(), now()
          FROM users u WHERE ${who}`
      : Number((await this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM users u WHERE ${who}`)[0]?.n ?? 0);
    if (!recipients) throw new AppException("NO_RECIPIENTS", "No customers match this audience", 422);
    let pushRow: string | null = null;
    if (b.channels.includes("PUSH")) {
      // One row for the whole push send; it is updated when the background send finishes.
      pushRow = (await this.prisma.notification.create({ data: { userId: null, audience: b.audience, channel: "PUSH", type: "PROMOTION", title: b.title, body: b.body, data, status: "QUEUED" } })).id;
      const id = pushRow;
      const ids = (await this.prisma.$queryRaw<Array<{ id: string }>>`SELECT u.id FROM users u WHERE ${who} AND EXISTS (SELECT 1 FROM device_tokens d WHERE d.user_id = u.id)`).map((r) => r.id);
      void this.notify
        .pushToUsers(ids, b.title, b.body, { type: "PROMOTION", broadcastId, ...(b.link ? { link: b.link } : {}) })
        .then((sent) => this.prisma.notification.update({ where: { id }, data: { status: "SENT", sentAt: new Date(), providerMessageId: `${sent} devices` } }))
        .catch(async (e) => {
          this.logger.error(`Broadcast push failed: ${(e as Error).message}`);
          await this.prisma.notification.update({ where: { id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500) } });
        });
    }
    await this.audit.log({ actorId: auth.userId, action: "notifications.broadcast", entityType: "broadcast", after: { broadcastId, title: b.title, audience: b.audience, channels: b.channels, recipients } });
    return { data: { id: broadcastId, recipients, channels: b.channels } };
  }

  @Get("broadcasts")
  @ApiZodQuery(pagination)
  async broadcasts(@Query(new ZodPipe(pagination)) q: z.infer<typeof pagination>) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; title: string; body: string; audience: string; sent_at: Date; inbox: bigint; read: bigint; push: string | null; push_status: string | null }>>`
      SELECT n.data ->> 'broadcastId' AS id, MAX(n.title) AS title, MAX(n.body) AS body, MAX(n.data ->> 'audience') AS audience, MIN(n.created_at) AS sent_at,
             COUNT(*) FILTER (WHERE n.channel = 'IN_APP') AS inbox, COUNT(*) FILTER (WHERE n.channel = 'IN_APP' AND n.read_at IS NOT NULL) AS read,
             MAX(n.provider_message_id) FILTER (WHERE n.channel = 'PUSH') AS push, MAX(n.status::text) FILTER (WHERE n.channel = 'PUSH') AS push_status
      FROM notifications n WHERE n.type = 'PROMOTION' AND n.data ? 'broadcastId'
      GROUP BY 1 ORDER BY 5 DESC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
    const total = await this.prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(DISTINCT data ->> 'broadcastId') AS n FROM notifications WHERE type = 'PROMOTION' AND data ? 'broadcastId'`;
    return {
      data: rows.map((r) => ({ id: r.id, title: r.title, body: r.body, audience: r.audience, audienceLabel: AUDIENCE[r.audience as Audience] ?? r.audience, sentAt: r.sent_at, inbox: Number(r.inbox), read: Number(r.read), push: r.push_status ? { status: r.push_status, result: r.push } : null })),
      meta: pageMeta(q.page, q.pageSize, Number(total[0]?.n ?? 0)),
    };
  }

  /** WHERE clause (on `users u`) for active customers who allow offers, in the chosen group. */
  private audience(a: Audience): Prisma.Sql {
    const month = Number(istDate().slice(5, 7));
    const bought = (since: Prisma.Sql | null) => Prisma.sql`(EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = u.id AND o.placed_at IS NOT NULL AND o.status <> 'CANCELLED' ${since ? Prisma.sql`AND o.placed_at >= ${since}` : Prisma.empty})
      OR EXISTS (SELECT 1 FROM pos_sales s WHERE s.customer_id = u.id AND s.status IN ('COMPLETED', 'REFUNDED') ${since ? Prisma.sql`AND s.completed_at >= ${since}` : Prisma.empty}))`;
    const days = (d: number) => Prisma.sql`now() - make_interval(days => ${d})`;
    const filter: Record<Audience, Prisma.Sql> = {
      ALL_CUSTOMERS: Prisma.empty,
      ORDERED_LAST_30_DAYS: Prisma.sql`AND ${bought(days(30))}`,
      NOT_ORDERED_60_DAYS: Prisma.sql`AND ${bought(null)} AND NOT ${bought(days(60))}`,
      BIRTHDAY_THIS_MONTH: Prisma.sql`AND EXTRACT(MONTH FROM u.date_of_birth) = ${month}`,
    };
    return Prisma.sql`u.type = 'CUSTOMER' AND u.status = 'ACTIVE' AND u.deleted_at IS NULL AND u.promo_opt_in ${filter[a]}`;
  }
}

/** One staff or customer inbox entry marked as read. */
@ApiTags("me")
@Controller("me/notifications")
export class MyNotificationReadController {
  constructor(private readonly prisma: PrismaService) {}

  @Post(":id/read")
  @HttpCode(HttpStatus.NO_CONTENT)
  async read(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId: auth.userId, readAt: null }, data: { readAt: new Date() } });
  }
}
