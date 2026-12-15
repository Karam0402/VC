import { Injectable, Logger } from "@nestjs/common";
import { fromJson, type KitchenStation, type Prisma } from "@erp/database";
import type { Namespace } from "socket.io";

type Tx = Prisma.TransactionClient;
const STATIONS: KitchenStation[] = ["FOOD_KITCHEN", "BAKERY", "BEVERAGE"];

/** "ORD/MAIN/2026-27/000123" → "123". */
const shortNumber = (doc: string) => String(Number(doc.split("/").pop() ?? "0") || doc.slice(-4));

/**
 * Kitchen tickets (KOTs): one per station per order or counter bill, for items made to order
 * (ready shelf items that track stock skip the kitchen). Screens get a "changed" push over Socket.IO
 * and reload, so a missed message only delays a screen until its next poll.
 */
@Injectable()
export class KitchenService {
  private readonly logger = new Logger("Kitchen");
  private server: Namespace | null = null;

  attach(server: Namespace) {
    this.server = server;
  }

  /** Tell every kitchen screen of the branch to refresh. Call after the transaction commits. */
  changed(branchId: string, reason: string) {
    try {
      this.server?.to(`branch:${branchId}`).emit("tickets.changed", { reason, at: new Date().toISOString() });
    } catch (e) {
      this.logger.warn(`Could not push kitchen update: ${(e as Error).message}`);
    }
  }

  async createForOrder(tx: Tx, orderId: string): Promise<number> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: { include: { productVariant: { select: { trackStock: true } }, addons: true, cakeCustomization: true } } },
    });
    let made = 0;
    for (const station of STATIONS) {
      const lines = order.items.filter((i) => i.kitchenStation === station && !i.productVariant.trackStock);
      if (!lines.length) continue;
      const exists = await tx.kitchenTicket.findUnique({ where: { orderId_station: { orderId, station } } });
      if (exists) continue;
      const urgent = order.scheduledFor ? order.scheduledFor.getTime() - Date.now() < 30 * 60_000 : false;
      await tx.kitchenTicket.create({
        data: {
          branchId: order.branchId,
          station,
          ticketNumber: `W${shortNumber(order.orderNumber)}`.slice(0, 16),
          orderId,
          priority: urgent ? "HIGH" : "NORMAL",
          dueAt: order.scheduledFor,
          items: {
            create: lines.map((l) => ({
              orderItemId: l.id,
              name: `${l.productName}${l.variantName ? ` (${l.variantName})` : ""}`,
              quantity: l.quantity,
              notes: [l.addons.length ? `+ ${l.addons.map((a) => `${a.name}${a.quantity > 1 ? ` ×${a.quantity}` : ""}`).join(", ")}` : null, l.cakeCustomization ? cakeNote(l.cakeCustomization) : null, l.notes].filter(Boolean).join(" · ") || null,
            })),
          },
        },
      });
      made++;
    }
    return made;
  }

  async createForPosSale(tx: Tx, saleId: string): Promise<number> {
    const sale = await tx.posSale.findUniqueOrThrow({ where: { id: saleId }, include: { items: { include: { productVariant: { select: { trackStock: true } } } } } });
    if (!sale.billNumber) return 0;
    let made = 0;
    for (const station of STATIONS) {
      const lines = sale.items.filter((i) => i.kitchenStation === station && !i.productVariant?.trackStock);
      if (!lines.length) continue;
      const exists = await tx.kitchenTicket.findUnique({ where: { posSaleId_station: { posSaleId: saleId, station } } });
      if (exists) continue;
      await tx.kitchenTicket.create({
        data: {
          branchId: sale.branchId,
          station,
          ticketNumber: `C${shortNumber(sale.billNumber)}`.slice(0, 16),
          posSaleId: saleId,
          items: {
            create: lines.map((l) => {
              const addons = fromJson<Array<{ name: string; quantity: number }>>(l.addons, []);
              return { posSaleItemId: l.id, name: `${l.productName}${l.variantName ? ` (${l.variantName})` : ""}`, quantity: Math.round(Number(l.quantity)), notes: addons.length ? `+ ${addons.map((a) => `${a.name}${a.quantity > 1 ? ` ×${a.quantity}` : ""}`).join(", ")}` : null };
            }),
          },
        },
      });
      made++;
    }
    return made;
  }

  /** The order or bill was cancelled: anything not yet handed over comes off the screens. */
  async cancelFor(tx: Tx, where: { orderId: string } | { posSaleId: string }): Promise<number> {
    const r = await tx.kitchenTicket.updateMany({ where: { ...where, status: { in: ["QUEUED", "IN_PROGRESS", "READY"] } }, data: { status: "CANCELLED" } });
    return r.count;
  }
}

function cakeNote(c: { flavour: string | null; weightKg: Prisma.Decimal; isEggless: boolean; shape: string | null; messageOnCake: string | null }) {
  return [c.flavour, `${c.weightKg.toString()} kg`, c.isEggless ? "EGGLESS" : null, c.shape, c.messageOnCake ? `Write: “${c.messageOnCake}”` : null].filter(Boolean).join(", ");
}
