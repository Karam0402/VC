import { Inject, Injectable } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ENV, type Env } from "../config/env";
import { AppException } from "../common/errors";

export const PAYMENT_GATEWAY = Symbol("PAYMENT_GATEWAY");

export interface GatewayOrder {
  id: string;
  amount: number; // paise
  currency: string;
}

/** What the API needs from a payment provider. Razorpay in production; a fake in tests. */
export interface PaymentGateway {
  readonly enabled: boolean;
  readonly publicKey: string | null;
  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>): Promise<GatewayOrder>;
  /** Checkout callback signature: HMAC-SHA256(order_id|payment_id, key_secret). */
  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean;
  /** Webhook signature: HMAC-SHA256(raw body, webhook secret). */
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean;
  refund(paymentId: string, amountPaise: number, notes: Record<string, string>): Promise<{ id: string; status: string }>;
}

export function hmacHex(secret: string, data: string | Buffer): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

@Injectable()
export class RazorpayGateway implements PaymentGateway {
  private static readonly API = "https://api.razorpay.com/v1";

  constructor(@Inject(ENV) private readonly env: Env) {}

  get enabled(): boolean {
    return !!(this.env.RAZORPAY_KEY_ID && this.env.RAZORPAY_KEY_SECRET);
  }

  get publicKey(): string | null {
    return this.env.RAZORPAY_KEY_ID ?? null;
  }

  private async call<T>(path: string, body: unknown): Promise<T> {
    if (!this.enabled) throw new AppException("PAYMENTS_NOT_CONFIGURED", "Online payment is not available right now. Please choose cash on delivery.", 503);
    const auth = Buffer.from(`${this.env.RAZORPAY_KEY_ID}:${this.env.RAZORPAY_KEY_SECRET}`).toString("base64");
    const res = await fetch(`${RazorpayGateway.API}${path}`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    if (!res.ok) throw new AppException("PAYMENT_GATEWAY_ERROR", json.error?.description ?? "The payment service did not respond. Please try again.", 502);
    return json;
  }

  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>): Promise<GatewayOrder> {
    return this.call<GatewayOrder>("/orders", { amount: amountPaise, currency: "INR", receipt, notes });
  }

  verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
    if (!this.env.RAZORPAY_KEY_SECRET) return false;
    return safeEqualHex(hmacHex(this.env.RAZORPAY_KEY_SECRET, `${orderId}|${paymentId}`), signature);
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    if (!this.env.RAZORPAY_WEBHOOK_SECRET) return false;
    return safeEqualHex(hmacHex(this.env.RAZORPAY_WEBHOOK_SECRET, rawBody), signature);
  }

  refund(paymentId: string, amountPaise: number, notes: Record<string, string>) {
    return this.call<{ id: string; status: string }>(`/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, notes, speed: "normal" });
  }
}
