import { Inject, Injectable, Logger } from "@nestjs/common";
import { toJson, type NotificationChannel, type OrderStatus } from "@erp/database";
import { GoogleAuth } from "google-auth-library";
import { ENV, type Env } from "../config/env";
import { PrismaService } from "../common/prisma.service";

const STATUS_TEXT: Partial<Record<OrderStatus, (n: string, pickup: boolean) => { title: string; body: string }>> = {
  PLACED: (n) => ({ title: "Order placed", body: `We've received order ${n}. We'll confirm it shortly.` }),
  CONFIRMED: (n) => ({ title: "Order confirmed", body: `Order ${n} is confirmed.` }),
  ACCEPTED: (n) => ({ title: "Order accepted", body: `The kitchen has accepted order ${n}.` }),
  PREPARING: (n) => ({ title: "Being prepared", body: `Order ${n} is being prepared.` }),
  READY_FOR_PICKUP: (n, pickup) => ({ title: pickup ? "Ready for pickup" : "Packed and ready", body: pickup ? `Order ${n} is ready. See you soon!` : `Order ${n} is packed and will leave shortly.` }),
  OUT_FOR_DELIVERY: (n) => ({ title: "Out for delivery", body: `Order ${n} is on its way.` }),
  DELIVERED: (n, pickup) => ({ title: pickup ? "Picked up" : "Delivered", body: `Order ${n} is complete. Enjoy, and tell us how it was!` }),
  CANCELLED: (n) => ({ title: "Order cancelled", body: `Order ${n} was cancelled. Any payment will be refunded to the original method.` }),
};

/**
 * Order notifications: always an in-app entry; plus a push to the customer's phones (FCM) and a
 * WhatsApp template message when those services are configured. Sending never blocks or fails an order.
 */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger("Notifications");
  private fcm: { auth: GoogleAuth; projectId: string } | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {
    if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      try {
        const credentials = JSON.parse(Buffer.from(env.FIREBASE_SERVICE_ACCOUNT_JSON, "base64").toString("utf8")) as { project_id: string };
        this.fcm = { auth: new GoogleAuth({ credentials, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] }), projectId: credentials.project_id };
      } catch {
        this.logger.error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid base64 JSON; push notifications are off");
      }
    }
  }

  /** Fire and forget: errors are recorded on the notification rows, never thrown. */
  orderStatus(orderId: string, status: OrderStatus): void {
    void this.sendOrderStatus(orderId, status).catch((e) => this.logger.error(`Order notification failed: ${(e as Error).message}`));
  }

  async sendOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
    const text = STATUS_TEXT[status];
    if (!text) return;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, orderNumber: true, fulfillmentType: true, customer: { select: { id: true, phone: true, deviceTokens: { select: { token: true } } } } },
    });
    if (!order) return;
    const { title, body } = text(order.orderNumber, order.fulfillmentType === "PICKUP");
    const data = { type: "ORDER_STATUS", orderId: order.id, status };
    const channels: NotificationChannel[] = ["IN_APP"];
    if (this.fcm && order.customer.deviceTokens.length) channels.push("PUSH");
    if (this.env.WHATSAPP_ACCESS_TOKEN && this.env.WHATSAPP_PHONE_NUMBER_ID && order.customer.phone) channels.push("WHATSAPP");

    for (const channel of channels) {
      const row = await this.prisma.notification.create({
        data: { userId: order.customer.id, channel, type: "ORDER_STATUS", title, body, data: toJson(data), status: channel === "IN_APP" ? "SENT" : "QUEUED", sentAt: channel === "IN_APP" ? new Date() : null },
      });
      if (channel === "IN_APP") continue;
      try {
        const id = channel === "PUSH" ? await this.push(order.customer.deviceTokens.map((t) => t.token), title, body, data) : await this.whatsapp(order.customer.phone!, order.orderNumber, title);
        await this.prisma.notification.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date(), providerMessageId: id } });
      } catch (e) {
        await this.prisma.notification.update({ where: { id: row.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500) } });
      }
    }
  }

  get pushEnabled(): boolean {
    return this.fcm !== null;
  }

  /** Push one message to many people's phones; returns how many devices accepted it. Errors per device are skipped. */
  async pushToUsers(userIds: string[], title: string, body: string, data: Record<string, string>): Promise<number> {
    if (!this.fcm || !userIds.length) return 0;
    let sent = 0;
    for (let i = 0; i < userIds.length; i += 500) {
      const tokens = await this.prisma.deviceToken.findMany({ where: { userId: { in: userIds.slice(i, i + 500) } }, select: { token: true } });
      for (const t of tokens) {
        try {
          await this.push([t.token], title, body, data);
          sent++;
        } catch (e) {
          this.logger.warn(`Push failed: ${(e as Error).message}`);
        }
      }
    }
    return sent;
  }

  private async push(tokens: string[], title: string, body: string, data: Record<string, string>): Promise<string> {
    const client = await this.fcm!.auth.getClient();
    const { token: accessToken } = await client.getAccessToken();
    let lastId = "";
    for (const token of tokens) {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${this.fcm!.projectId}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { token, notification: { title, body }, data, android: { notification: { channel_id: "orders" } } } }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => ({}))) as { name?: string; error?: { status?: string; message?: string } };
      if (res.ok) lastId = json.name ?? lastId;
      else if (json.error?.status === "NOT_FOUND" || json.error?.status === "UNREGISTERED") await this.prisma.deviceToken.deleteMany({ where: { token } }); // app uninstalled
      else throw new Error(json.error?.message ?? `FCM ${res.status}`);
    }
    return lastId;
  }

  private async whatsapp(phone: string, orderNumber: string, status: string): Promise<string> {
    const res = await fetch(`https://graph.facebook.com/v21.0/${this.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: phone.replace(/^\+/, ""),
        type: "template",
        template: { name: this.env.WHATSAPP_ORDER_TEMPLATE, language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: orderNumber }, { type: "text", text: status }] }] },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: Array<{ id: string }>; error?: { message?: string } };
    if (!res.ok) throw new Error(json.error?.message ?? `WhatsApp ${res.status}`);
    return json.messages?.[0]?.id ?? "";
  }
}
