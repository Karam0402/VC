"use client";
import type { PaymentHandoff } from "@erp/api-client";

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (options: Record<string, unknown>) => { open(): void; on(event: string, cb: (r: { error?: { description?: string } }) => void): void };

let loading: Promise<RazorpayCtor> | null = null;

function load(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Razorpay failed to load")));
    s.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(s);
  });
  return loading;
}

export type PaymentOutcome = { status: "paid"; razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string } | { status: "dismissed" } | { status: "failed"; message: string };

/**
 * Open Razorpay Checkout for an order. Only the public key id reaches the browser; the server created the
 * Razorpay order and will verify the returned signature with the secret.
 */
export async function payWithRazorpay(handoff: PaymentHandoff, prefill: { name?: string | null; email?: string | null; contact?: string | null }, storeName: string): Promise<PaymentOutcome> {
  const Razorpay = await load();
  return new Promise((resolve) => {
    let settled = false;
    let lastError: string | null = null;
    const done = (o: PaymentOutcome) => {
      if (!settled) {
        settled = true;
        resolve(o);
      }
    };
    const rzp = new Razorpay({
      key: handoff.keyId,
      amount: handoff.amount,
      currency: handoff.currency,
      order_id: handoff.razorpayOrderId,
      name: storeName,
      description: `Order ${handoff.orderNumber}`,
      prefill: { name: prefill.name ?? undefined, email: prefill.email ?? undefined, contact: prefill.contact ?? undefined },
      theme: { color: "#f26f1d" },
      handler: (r: RazorpayResponse) => done({ status: "paid", razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature }),
      // A failed attempt keeps the window open so the customer can retry with another method.
      modal: { ondismiss: () => done(lastError ? { status: "failed", message: lastError } : { status: "dismissed" }) },
    });
    rzp.on("payment.failed", (r) => {
      lastError = r.error?.description ?? "Payment failed";
    });
    rzp.open();
  });
}
