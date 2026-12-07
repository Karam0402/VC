import { Controller, Get, HttpCode, HttpStatus, Logger, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { KitchenStation, KitchenTicketStatus, Prisma } from "@erp/database";
import { PERMISSIONS } from "@erp/shared-types";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser, RequirePermissions, UserTypes } from "../common/decorators";
import { AppException } from "../common/errors";
import { PrismaService } from "../common/prisma.service";
import { OrdersService } from "../commerce/orders.service";
import { branchFor } from "../inventory/branch";
import { KitchenService } from "./kitchen.service";

const ticketInclude = {
  items: { orderBy: { id: "asc" } },
  order: { select: { id: true, orderNumber: true, status: true, fulfillmentType: true, scheduledFor: true, customerNotes: true, customer: { select: { fullName: true } } } },
  posSale: { select: { id: true, billNumber: true, customerName: true } },
} satisfies Prisma.KitchenTicketInclude;
type TicketRow = Prisma.KitchenTicketGetPayload<{ include: typeof ticketInclude }>;

const NEXT: Record<"start" | "ready" | "served" | "recall", { from: KitchenTicketStatus[]; to: KitchenTicketStatus }> = {
  start: { from: ["QUEUED"], to: "IN_PROGRESS" },
  ready: { from: ["QUEUED", "IN_PROGRESS"], to: "READY" },
  served: { from: ["READY"], to: "SERVED" },
  recall: { from: ["READY", "SERVED"], to: "IN_PROGRESS" },
};

/** Kitchen display: tickets per station, bumped through cooking → ready → handed over, kept in step with the order. */
@ApiTags("kitchen display")
@UserTypes("STAFF", "ADMIN")
@RequirePermissions(PERMISSIONS.KITCHEN_VIEW)
@Controller("kds")
export class KdsController {
  private readonly logger = new Logger("KDS");

  constructor(
    private readonly prisma: PrismaService,
    private readonly kitchen: KitchenService,
    private readonly orders: OrdersService,
  ) {}

  private present(t: TicketRow, now = Date.now()) {
    return {
      id: t.id,
      ticketNumber: t.ticketNumber,
      station: t.station,
      status: t.status,
      priority: t.priority,
      source: t.order
        ? { type: "ONLINE" as const, id: t.order.id, number: t.order.orderNumber, fulfillmentType: t.order.fulfillmentType, customer: t.order.customer.fullName, notes: t.order.customerNotes }
        : { type: "COUNTER" as const, id: t.posSale!.id, number: t.posSale!.billNumber, fulfillmentType: null, customer: t.posSale!.customerName, notes: null },
      dueAt: t.dueAt,
      createdAt: t.createdAt,
      startedAt: t.startedAt,
      readyAt: t.readyAt,
      waitingMinutes: Math.floor((now - (t.dueAt && t.dueAt.getTime() < now ? t.dueAt.getTime() : t.createdAt.getTime())) / 60_000),
      late: !!t.dueAt && t.dueAt.getTime() < now && t.status !== "READY" && t.status !== "SERVED",
      items: t.items.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity, notes: i.notes, done: i.status === "READY" || i.status === "SERVED" })),
    };
  }

  /** Active tickets (waiting, cooking, ready) or the last two hours of handed-over ones. Orders for later days show from 2 hours before they are due. */
  @Get("tickets")
  async tickets(@CurrentUser() auth: AuthContext, @Query("station") station?: string, @Query("view") view?: string) {
    const branchId = await branchFor(this.prisma, auth);
    const st = ["FOOD_KITCHEN", "BAKERY", "BEVERAGE"].includes(station ?? "") ? (station as KitchenStation) : undefined;
    const now = new Date();
    const done = view === "done";
    const rows = await this.prisma.kitchenTicket.findMany({
      where: {
        branchId,
        ...(st ? { station: st } : {}),
        ...(done ? { status: { in: ["SERVED", "CANCELLED"] }, updatedAt: { gte: new Date(now.getTime() - 2 * 3_600_000) } } : { status: { in: ["QUEUED", "IN_PROGRESS", "READY"] }, OR: [{ dueAt: null }, { dueAt: { lte: new Date(now.getTime() + 2 * 3_600_000) } }] }),
      },
      include: ticketInclude,
      orderBy: done ? [{ updatedAt: "desc" }] : [{ priority: "desc" }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 100,
    });
    const later = done ? 0 : await this.prisma.kitchenTicket.count({ where: { branchId, ...(st ? { station: st } : {}), status: { in: ["QUEUED", "IN_PROGRESS"] }, dueAt: { gt: new Date(now.getTime() + 2 * 3_600_000) } } });
    return { data: rows.map((t) => this.present(t, now.getTime())), meta: { scheduledLater: later, serverTime: now.toISOString() } };
  }

  @Post("tickets/:id/:action")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.KITCHEN_UPDATE)
  async bump(@CurrentUser() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Param("action") action: string) {
    const step = NEXT[action as keyof typeof NEXT];
    if (!step) throw AppException.notFound("Action");
    const t = await this.prisma.kitchenTicket.findUnique({ where: { id }, include: ticketInclude });
    if (!t) throw AppException.notFound("Ticket");
    if (auth.branchId && t.branchId !== auth.branchId) throw AppException.forbidden("This ticket belongs to another branch");
    const me = await this.prisma.staffProfile.findUnique({ where: { userId: auth.userId }, select: { id: true } });
    const now = new Date();
    const n = await this.prisma.kitchenTicket.updateMany({
      where: { id, status: { in: step.from } },
      data: {
        status: step.to,
        ...(step.to === "IN_PROGRESS" && !t.startedAt ? { startedAt: now, ...(me ? { assignedToId: me.id } : {}) } : {}),
        ...(step.to === "READY" ? { readyAt: now, startedAt: t.startedAt ?? now } : {}),
        ...(action === "recall" ? { readyAt: null } : {}),
      },
    });
    if (n.count !== 1) throw AppException.conflict("TICKET_STATE", "Someone else just changed this ticket. The screen has been refreshed.");
    if (step.to === "READY") await this.prisma.kitchenTicketItem.updateMany({ where: { ticketId: id }, data: { status: "READY" } });
    if (action === "recall") await this.prisma.kitchenTicketItem.updateMany({ where: { ticketId: id }, data: { status: "IN_PROGRESS" } });
    await this.syncOrder(t, step.to, auth);
    this.kitchen.changed(t.branchId, `ticket.${action}`);
    const fresh = await this.prisma.kitchenTicket.findUniqueOrThrow({ where: { id }, include: ticketInclude });
    return { data: this.present(fresh) };
  }

  /** Tick a single dish off on a long ticket (does not change the ticket). */
  @Post("items/:id/toggle")
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.KITCHEN_UPDATE)
  async toggleItem(@Param("id", ParseUUIDPipe) id: string) {
    const i = await this.prisma.kitchenTicketItem.findUnique({ where: { id }, include: { ticket: true } });
    if (!i) throw AppException.notFound("Item");
    if (i.ticket.status === "SERVED" || i.ticket.status === "CANCELLED") throw AppException.conflict("TICKET_STATE", "This ticket is closed");
    await this.prisma.kitchenTicketItem.update({ where: { id }, data: { status: i.status === "READY" ? "IN_PROGRESS" : "READY" } });
    this.kitchen.changed(i.ticket.branchId, "item.toggle");
    return { data: { id, done: i.status !== "READY" } };
  }

  /** Keep the customer's order status in step: cooking starts → "Being prepared"; every station ready → ready/packed. */
  private async syncOrder(t: TicketRow, to: KitchenTicketStatus, auth: AuthContext) {
    if (!t.order) return;
    const actor = { userId: auth.userId, type: "STAFF" as const };
    try {
      if ((to === "IN_PROGRESS" || to === "READY") && (t.order.status === "ACCEPTED" || t.order.status === "CONFIRMED")) {
        if (t.order.status === "CONFIRMED") await this.orders.transition(t.order.id, "ACCEPTED", actor, { note: "Started in the kitchen" });
        await this.orders.transition(t.order.id, "PREPARING", actor, { note: "Kitchen started cooking" });
      }
      if (to === "READY") {
        const open = await this.prisma.kitchenTicket.count({ where: { orderId: t.order.id, status: { in: ["QUEUED", "IN_PROGRESS"] } } });
        const order = await this.prisma.order.findUniqueOrThrow({ where: { id: t.order.id }, select: { status: true } });
        if (!open && order.status === "PREPARING") await this.orders.transition(t.order.id, "READY_FOR_PICKUP", actor, { note: "All kitchen tickets ready" });
      }
    } catch (e) {
      // The order may have moved on (cancelled, or staff already marked it). The kitchen screen still updates.
      this.logger.warn(`Order ${t.order.orderNumber} not moved: ${(e as Error).message}`);
    }
  }
}
