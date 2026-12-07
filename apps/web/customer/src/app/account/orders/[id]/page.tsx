"use client";
import { formatDateTime, formatINR, formatPhone, orderStatusLabel, PAYMENT_STATUS_LABEL, type Order } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth } from "@/components/auth-context";
import { CART_KEY, errorMessage } from "@/components/cart";
import { api } from "@/lib/api";
import { payForOrder } from "@/lib/pay";
import { StatusBadge } from "../status-badge";

function Tracking({ order }: { order: Order }) {
  if (order.tracking.cancelled) {
    return (
      <div className="rounded-xl bg-stone-100 p-4 text-sm" data-testid="cancelled">
        <p className="font-semibold">Cancelled {formatDateTime(order.tracking.cancelled.at)}</p>
        {order.tracking.cancelled.reason ? <p className="text-stone-600">{order.tracking.cancelled.reason}</p> : null}
      </div>
    );
  }
  if (order.status === "PENDING_PAYMENT") return null;
  return (
    <ol className="space-y-0" aria-label="Order progress">
      {order.tracking.steps.map((s, i) => {
        const current = s.done && !order.tracking.steps[i + 1]?.done;
        return (
          <li key={s.status} className="flex gap-3" data-done={s.done}>
            <div className="flex flex-col items-center">
              <span className={`grid size-6 place-items-center rounded-full text-xs font-bold ${s.done ? "bg-brand-600 text-white" : "border-2 border-stone-300 bg-white"} ${current ? "ring-4 ring-brand-100" : ""}`}>{s.done ? "✓" : ""}</span>
              {i < order.tracking.steps.length - 1 ? <span className={`w-0.5 flex-1 ${order.tracking.steps[i + 1]?.done ? "bg-brand-500" : "bg-stone-200"}`} /> : null}
            </div>
            <div className="pb-5">
              <p className={`text-sm ${current ? "font-semibold" : s.done ? "" : "text-stone-500"}`}>{orderStatusLabel(s.status, order.fulfillmentType)}</p>
              {s.at ? <p className="text-xs text-stone-500">{formatDateTime(s.at)}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function CancelForm({ order, onDone }: { order: Order; onDone: (o: Order) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const cancel = useMutation({ mutationFn: () => api.orders.cancel(order.id, reason.trim()), onSuccess: onDone });
  if (!open) {
    return (
      <button type="button" className="btn-ghost text-red-700" onClick={() => setOpen(true)} data-testid="cancel-order">
        Cancel order
      </button>
    );
  }
  return (
    <form className="w-full space-y-2 rounded-xl border border-red-200 p-4" onSubmit={(e) => (e.preventDefault(), cancel.mutate())}>
      <label htmlFor="reason" className="label">
        Why are you cancelling?
      </label>
      <select id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">Choose a reason</option>
        <option>Ordered by mistake</option>
        <option>Want to change items</option>
        <option>Delivery time is too late</option>
        <option>Found a better price</option>
        <option>Other</option>
      </select>
      {order.paymentStatus === "PAID" ? <p className="text-sm text-stone-600">Your payment of {formatINR(order.totals.paid)} will be refunded to the original method in 5 to 7 working days.</p> : null}
      {cancel.isError ? (
        <p className="text-sm text-red-700" role="alert">
          {errorMessage(cancel.error)}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button className="btn-primary bg-red-600 hover:bg-red-700" disabled={!reason || cancel.isPending} data-testid="confirm-cancel">
          {cancel.isPending ? "Cancelling…" : "Cancel order"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Keep order
        </button>
      </div>
    </form>
  );
}

function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [notice, setNotice] = useState<string | null>(params.get("payment"));
  const key = ["orders", "detail", id];
  const { data: order, isLoading, isError, error } = useQuery({
    queryKey: key,
    queryFn: () => api.orders.get(id),
    refetchInterval: (q) => (q.state.data && !["DELIVERED", "CANCELLED"].includes(q.state.data.status) ? 20_000 : false),
  });
  const set = (o: Order) => {
    qc.setQueryData(key, o);
    void qc.invalidateQueries({ queryKey: ["orders"] });
  };

  const pay = useMutation({
    mutationFn: async () => {
      const handoff = await api.orders.pay(id);
      return payForOrder(id, handoff, user);
    },
    onSuccess: (r) => (r.ok ? (set(r.order), setNotice(null)) : setNotice(r.message)),
  });
  const reorder = useMutation({
    mutationFn: () => api.orders.reorder(id),
    onSuccess: (r) => {
      qc.setQueryData(CART_KEY, r.cart);
      router.push(r.skipped.length ? `/cart?skipped=${encodeURIComponent(r.skipped.join(", "))}` : "/cart");
    },
  });
  const invoice = useMutation({
    mutationFn: async () => {
      const blob = await api.orders.invoice(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `invoice-${order?.invoice?.number.replace(/\//g, "-") ?? id}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  });

  if (isLoading) return <div className="h-64 animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  if (isError || !order) return <p className="rounded-xl bg-red-50 p-6 text-red-800">{errorMessage(error)}</p>;

  const t = order.totals;
  return (
    <div className="space-y-6">
      {params.get("placed") && order.status !== "PENDING_PAYMENT" && order.status !== "CANCELLED" ? (
        <div className="rounded-xl bg-veg/10 p-4 text-veg" role="status" data-testid="order-placed">
          <p className="font-semibold">Thank you! Your order is placed.</p>
          <p className="text-sm">We&apos;ll keep you posted here as it moves along.</p>
        </div>
      ) : null}
      {notice && order.canPay ? (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          {notice}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/account/orders" className="text-sm text-stone-500 hover:underline">
            ← All orders
          </Link>
          <h1 className="font-display text-2xl font-bold text-choco-700">Order #{order.orderNumber}</h1>
          <p className="text-sm text-stone-500">
            {formatDateTime(order.placedAt ?? order.createdAt)} · {order.fulfillmentType === "PICKUP" ? "Pickup" : "Delivery"}
            {order.scheduledFor ? ` · for ${formatDateTime(order.scheduledFor)}${order.slot ? ` (${order.slot})` : ""}` : ""}
          </p>
        </div>
        <StatusBadge status={order.status} label={orderStatusLabel(order.status, order.fulfillmentType)} />
      </div>

      <div className="flex flex-wrap gap-2">
        {order.canPay ? (
          <button type="button" className="btn-primary" onClick={() => pay.mutate()} disabled={pay.isPending} data-testid="pay-now">
            {pay.isPending ? "Opening payment…" : `Pay ${formatINR(t.total)}`}
          </button>
        ) : null}
        {order.invoice ? (
          <button type="button" className="btn-outline" onClick={() => invoice.mutate()} disabled={invoice.isPending} data-testid="download-invoice">
            {invoice.isPending ? "Preparing…" : "Download invoice"}
          </button>
        ) : null}
        {["DELIVERED", "CANCELLED"].includes(order.status) ? (
          <button type="button" className="btn-outline" onClick={() => reorder.mutate()} disabled={reorder.isPending} data-testid="reorder">
            Order again
          </button>
        ) : null}
        {order.canCancel ? <CancelForm order={order} onDone={set} /> : null}
      </div>
      {[pay, reorder, invoice].map((m, i) => (m.isError ? <p key={i} className="text-sm text-red-700" role="alert">{errorMessage(m.error)}</p> : null))}

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Status</h2>
          <Tracking order={order} />
          {order.status === "PENDING_PAYMENT" ? <p className="text-sm text-stone-600">Complete the payment to confirm this order. Unpaid orders are cancelled automatically after a few minutes.</p> : null}
          {order.deliveryPartner ? (
            <p className="mt-2 text-sm">
              Delivery partner: <span className="font-medium">{order.deliveryPartner.name}</span>
              {order.deliveryPartner.phone ? (
                <a href={`tel:${order.deliveryPartner.phone}`} className="ml-2 text-brand-700 underline">
                  Call
                </a>
              ) : null}
            </p>
          ) : null}
        </section>

        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">{order.fulfillmentType === "PICKUP" ? "Pickup" : "Delivering to"}</h2>
          {order.deliveryAddress ? (
            <p className="text-sm text-stone-700">
              {order.deliveryAddress.recipientName}, {formatPhone(order.deliveryAddress.phone)}
              <br />
              {[order.deliveryAddress.addressLine1, order.deliveryAddress.addressLine2, order.deliveryAddress.landmark].filter(Boolean).join(", ")}
              <br />
              {order.deliveryAddress.city}, {order.deliveryAddress.state} {order.deliveryAddress.pincode}
            </p>
          ) : (
            <p className="text-sm text-stone-700">Collect from the store. Show this order number at the counter.</p>
          )}
          {order.notes ? <p className="text-sm text-stone-600">Note: {order.notes}</p> : null}
          <p className="text-sm">
            Payment: <span className="font-medium">{PAYMENT_STATUS_LABEL[order.paymentStatus]}</span>
          </p>
          {order.refunds.map((r, i) => (
            <p key={i} className="text-sm text-stone-600">
              Refund of {formatINR(r.amount)}: {r.status === "COMPLETED" ? "sent to your original payment method" : r.status.toLowerCase()}
            </p>
          ))}
        </section>
      </div>

      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Items</h2>
        <ul className="divide-y divide-stone-100 text-sm">
          {order.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-2">
              <div>
                <p>
                  {i.quantity} × {i.productName} <span className="text-stone-500">({i.variantName})</span>
                </p>
                {i.cake ? (
                  <p className="text-stone-500">
                    {i.cake.flavour}, {i.cake.weightKg} kg, {i.cake.isEggless ? "eggless" : "with egg"}
                    {i.cake.messageOnCake ? `, “${i.cake.messageOnCake}”` : ""}
                  </p>
                ) : null}
                {i.addons.length ? <p className="text-stone-500">+ {i.addons.map((a) => a.name).join(", ")}</p> : null}
              </div>
              <span className="tabular-nums">{formatINR(i.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-stone-200 pt-3 text-sm" data-testid="order-totals">
          <div className="flex justify-between">
            <dt>Items</dt>
            <dd>{formatINR(t.subtotal)}</dd>
          </div>
          {Number(t.couponDiscount) > 0 ? (
            <div className="flex justify-between text-veg">
              <dt>Coupon {order.couponCode}</dt>
              <dd>−{formatINR(t.couponDiscount)}</dd>
            </div>
          ) : null}
          {Number(t.loyaltyDiscount) > 0 ? (
            <div className="flex justify-between text-veg">
              <dt>Reward points</dt>
              <dd>−{formatINR(t.loyaltyDiscount)}</dd>
            </div>
          ) : null}
          {order.fulfillmentType === "DELIVERY" ? (
            <div className="flex justify-between">
              <dt>Delivery</dt>
              <dd>{Number(t.deliveryCharge) > 0 ? formatINR(t.deliveryCharge) : "Free"}</dd>
            </div>
          ) : null}
          <div className="flex justify-between text-stone-500">
            <dt>GST included</dt>
            <dd>{formatINR(t.tax)}</dd>
          </div>
          <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold">
            <dt>Total</dt>
            <dd data-testid="order-total">{formatINR(t.total)}</dd>
          </div>
        </dl>
        {order.loyalty.earned > 0 ? <p className="mt-2 text-sm text-veg">You earned {order.loyalty.earned} reward points on this order.</p> : null}
      </section>
    </div>
  );
}

export default function OrderPage() {
  return (
    <Suspense>
      <OrderDetail />
    </Suspense>
  );
}
