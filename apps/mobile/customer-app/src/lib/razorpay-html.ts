import type { PaymentHandoff } from "@erp/api-client";

/**
 * A tiny page that opens Razorpay Checkout inside a WebView and posts the result back to the app.
 * Works in Expo Go and store builds alike (no native Razorpay SDK needed). Only the public key id is used;
 * the API verifies the signature with the secret.
 */
export function razorpayCheckoutHtml(h: PaymentHandoff, prefill: { name?: string | null; email?: string | null; contact?: string | null }, storeName: string): string {
  const options = {
    key: h.keyId,
    amount: h.amount,
    currency: h.currency,
    order_id: h.razorpayOrderId,
    name: storeName,
    description: `Order ${h.orderNumber}`,
    prefill: { name: prefill.name ?? undefined, email: prefill.email ?? undefined, contact: prefill.contact ?? undefined },
    theme: { color: "#F26F1D" },
  };
  // JSON inside <script>: escape "<" so no value can close the tag.
  const json = JSON.stringify(options).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#57534e}</style></head>
<body><p id="m">Opening secure payment…</p>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
  var post = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  var lastError = null;
  try {
    var o = ${json};
    o.handler = function (r) { post({ type: "paid", razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature }); };
    o.modal = { ondismiss: function () { post(lastError ? { type: "failed", message: lastError } : { type: "dismissed" }); } };
    var rzp = new Razorpay(o);
    rzp.on("payment.failed", function (r) { lastError = (r.error && r.error.description) || "Payment failed"; });
    rzp.open();
  } catch (e) { post({ type: "error", message: "Couldn't load the payment window. Check your connection." }); }
</script></body></html>`;
}

export type PaymentMessage =
  | { type: "paid"; razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }
  | { type: "dismissed" }
  | { type: "failed" | "error"; message: string };
