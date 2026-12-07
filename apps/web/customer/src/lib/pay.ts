"use client";
import type { Order, PaymentHandoff, SessionUser } from "@erp/api-client";
import { api } from "./api";
import { payWithRazorpay } from "./razorpay";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

/**
 * Open Razorpay for an order and confirm the payment with our API.
 * Resolves to the updated order when paid, or a message when the customer closed the window or it failed.
 * (If verification can't reach us, Razorpay's webhook still confirms the payment on the server.)
 */
export async function payForOrder(orderId: string, handoff: PaymentHandoff, user: SessionUser | null): Promise<{ ok: true; order: Order } | { ok: false; message: string }> {
  const outcome = await payWithRazorpay(handoff, { name: user?.fullName, email: user?.email, contact: user?.phone }, STORE_NAME);
  if (outcome.status === "dismissed") return { ok: false, message: "Payment was not completed. You can pay from your order page." };
  if (outcome.status === "failed") return { ok: false, message: `${outcome.message}. You can try again from your order page.` };
  const order = await api.orders.verifyPayment(orderId, { razorpayOrderId: outcome.razorpayOrderId, razorpayPaymentId: outcome.razorpayPaymentId, razorpaySignature: outcome.razorpaySignature });
  return { ok: true, order };
}
