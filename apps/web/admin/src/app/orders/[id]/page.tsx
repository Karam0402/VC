"use client";
import { formatDateTime, formatINR, formatPhone, orderStatusLabel, PAYMENT_STATUS_LABEL, type AdminOrder, type OrderStatus } from "@erp/api-client";
import { nextOrderStatuses, PERMISSIONS } from "@erp/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { ErrorText, Modal, PageHeader, Pill, Skeleton, StatusBadge } from "@/components/ui";
import { admin } from "@/lib/api";
import { saveBlob } from "@/lib/download";

const ACTION_LABEL: Partial<Record<OrderStatus, string>> = {
  CONFIRMED: "Confirm order",
  ACCEPTED: "Accept for kitchen",
  PREPARING: "Start preparing",
  READY_FOR_PICKUP: "Mark ready",
  OUT_FOR_DELIVERY: "Send out for delivery",
  DELIVERED: "Mark completed",
};

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between py-0.5 ${strong ? "font-semibold" : ""}`}>
      <dt className="text-stone-600">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function StatusActions({ order, onDone }: { order: AdminOrder; onDone: (o: AdminOrder) => void }) {
  const { can } = useAuth();
  const [partner, setPartner] = useState({ name: "", phone: "" });
  const [askPartner, setAskPartner] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const move = useMutation({
    mutationFn: (body: { status: OrderStatus; note?: string; deliveryPartnerName?: string; deliveryPartnerPhone?: string }) => admin.orders.setStatus(order.id, { ...body, version: order.version }),
    onSuccess: (o) => {
      setAskPartner(false);
      setCancelOpen(false);
      onDone(o);
    },
  });
  if (!can(PERMISSIONS.ORDERS_UPDATE_STATUS)) return null;
  const next = nextOrderStatuses(order.status, { fulfillmentType: order.fulfillmentType, actor: "STAFF" });
  const forward = next.filter((s) => s !== "CANCELLED");
  const canCancel = next.includes("CANCELLED") && can(PERMISSIONS.ORDERS_CANCEL);
  if (!forward.length && !canCancel) return null;

  return (
    <section className="card p-4">
      <h2 className="mb-3 font-semibold">Next step</h2>
      <div className="flex flex-wrap gap-2">
        {forward.map((s) => (
          <button
            key={s}
            type="button"
            className="btn-primary"
            disabled={move.isPending}
            onClick={() => (s === "OUT_FOR_DELIVERY" ? setAskPartner(true) : move.mutate({ status: s }))}
          >
            {ACTION_LABEL[s] ?? orderStatusLabel(s, order.fulfillmentType)}
          </button>
        ))}
        {canCancel ? (
          <button type="button" className="btn-outline text-red-700" onClick={() => setCancelOpen(true)}>
            Cancel order
          </button>
        ) : null}
      </div>
      {order.status === "PENDING_PAYMENT" ? <p className="mt-2 text-sm text-stone-600">This order moves on by itself once the customer pays.</p> : null}
      {move.isError && !askPartner && !cancelOpen ? (
        <div className="mt-3">
          <ErrorText error={move.error} />
        </div>
      ) : null}

      <Modal open={askPartner} title="Send out for delivery" onClose={() => setAskPartner(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            move.mutate({ status: "OUT_FOR_DELIVERY", deliveryPartnerName: partner.name || undefined, deliveryPartnerPhone: partner.phone || undefined });
          }}
        >
          <p className="text-sm text-stone-600">The customer sees the delivery person's name and phone number on their order.</p>
          <div>
            <label className="label" htmlFor="dp-name">Delivery person</label>
            <input id="dp-name" className="input" value={partner.name} onChange={(e) => setPartner({ ...partner, name: e.target.value })} maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor="dp-phone">Phone</label>
            <input id="dp-phone" className="input" inputMode="tel" value={partner.phone} onChange={(e) => setPartner({ ...partner, phone: e.target.value })} maxLength={20} />
          </div>
          <ErrorText error={move.error} />
          <button type="submit" className="btn-primary" disabled={move.isPending}>
            {move.isPending ? "Saving…" : "Send out"}
          </button>
        </form>
      </Modal>

      <Modal open={cancelOpen} title={`Cancel ${order.orderNumber}`} onClose={() => setCancelOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            move.mutate({ status: "CANCELLED", note: reason.trim() });
          }}
        >
          <p className="text-sm text-stone-600">
            The customer is told about the cancellation. {Number(order.totals.paid) > 0 ? "Online payments are refunded in full automatically." : ""} Loyalty points used on this order are returned.
          </p>
          <div>
            <label className="label" htmlFor="cancel-reason">Reason (the customer sees this)</label>
            <textarea id="cancel-reason" className="input" rows={3} required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <ErrorText error={move.error} />
          <button type="submit" className="btn-danger" disabled={move.isPending || reason.trim().length < 3}>
            {move.isPending ? "Cancelling…" : "Cancel order"}
          </button>
        </form>
      </Modal>
    </section>
  );
}

function RefundButton({ order, onDone }: { order: AdminOrder; onDone: () => void }) {
  const { can } = useAuth();
  const refundable = Math.max(0, Number(order.totals.paid) - Number(order.totals.refunded));
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(refundable.toFixed(2));
  const [reason, setReason] = useState("");
  const refund = useMutation({
    mutationFn: () => admin.orders.refund(order.id, { amount: Number(amount).toFixed(2), reason: reason.trim() }),
    onSuccess: () => {
      setOpen(false);
      setReason("");
      onDone();
    },
  });
  if (!can(PERMISSIONS.ORDERS_REFUND) || refundable <= 0 || order.paymentProvider !== "RAZORPAY") return null;
  return (
    <>
      <button type="button" className="btn-outline" onClick={() => { setAmount(refundable.toFixed(2)); setOpen(true); }}>
        Refund
      </button>
      <Modal open={open} title="Refund payment" onClose={() => setOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            refund.mutate();
          }}
        >
          <p className="text-sm text-stone-600">Up to {formatINR(refundable)} can be refunded to the customer's original payment method through Razorpay.</p>
          <div>
            <label className="label" htmlFor="refund-amount">Amount (₹)</label>
            <input id="refund-amount" className="input" type="number" min="1" step="0.01" max={refundable} required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="refund-reason">Reason</label>
            <textarea id="refund-reason" className="input" rows={2} required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <ErrorText error={refund.error} />
          <button type="submit" className="btn-primary" disabled={refund.isPending}>
            {refund.isPending ? "Refunding…" : `Refund ${formatINR(Number(amount) || 0)}`}
          </button>
        </form>
      </Modal>
    </>
  );
}

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-order", id], queryFn: () => admin.orders.get(id), refetchInterval: 20_000, enabled: can(PERMISSIONS.ORDERS_VIEW) });
  const invoice = useMutation({ mutationFn: async () => saveBlob(await admin.orders.invoice(id), `invoice-${q.data?.invoice?.number.replace(/\//g, "-") ?? id}.pdf`) });

  if (!can(PERMISSIONS.ORDERS_VIEW)) return <NoAccess />;
  if (q.isPending) return <Skeleton h="h-96" />;
  if (q.isError) return <ErrorText error={q.error} />;
  const o = q.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-order", id] });
  const t = o.totals;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/orders" className="text-brand-700 hover:underline">
          ← Orders
        </Link>
      </p>
      <PageHeader
        title={o.orderNumber}
        sub={
          <>
            Placed {formatDateTime(o.placedAt ?? o.createdAt)} · {o.fulfillmentType === "DELIVERY" ? "Delivery" : "Pickup"} · {o.channel === "WEB" ? "Website" : o.channel === "ANDROID" ? "Android app" : o.channel === "IOS" ? "iPhone app" : o.channel}
          </>
        }
      >
        <StatusBadge status={o.status} fulfillment={o.fulfillmentType} />
        {o.invoice ? (
          <button type="button" className="btn-outline" onClick={() => invoice.mutate()} disabled={invoice.isPending} data-testid="download-invoice">
            {invoice.isPending ? "Preparing…" : "Invoice PDF"}
          </button>
        ) : null}
        <RefundButton order={o} onDone={refresh} />
      </PageHeader>
      <ErrorText error={invoice.error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <StatusActions
            order={o}
            onDone={(next) => {
              qc.setQueryData(["admin-order", id], next);
              qc.invalidateQueries({ queryKey: ["admin-orders"] });
            }}
          />

          <section className="card">
            <h2 className="border-b border-stone-100 p-4 font-semibold">Items</h2>
            <ul>
              {o.items.map((it) => (
                <li key={it.id} className="flex justify-between gap-3 border-b border-stone-100 p-4 last:border-0">
                  <div className="text-sm">
                    <p className="font-medium">
                      {it.quantity} × {it.productName}
                      {it.variantName ? <span className="text-stone-500"> ({it.variantName})</span> : null}
                    </p>
                    {it.addons.length ? <p className="text-stone-600">+ {it.addons.map((a) => a.name).join(", ")}</p> : null}
                    {it.cake ? (
                      <p className="text-stone-600">
                        {[it.cake.flavour, `${it.cake.weightKg} kg`, it.cake.shape, it.cake.design, it.cake.isEggless ? "Eggless" : null].filter(Boolean).join(" · ")}
                        {it.cake.messageOnCake ? <span className="block">Message: “{it.cake.messageOnCake}”</span> : null}
                        {it.cake.instructions ? <span className="block">Instructions: {it.cake.instructions}</span> : null}
                        {it.cake.referenceImageUrl ? (
                          <a href={it.cake.referenceImageUrl} target="_blank" rel="noreferrer" className="block text-brand-700 underline">
                            Reference photo
                          </a>
                        ) : null}
                      </p>
                    ) : null}
                    {it.notes ? <p className="text-amber-800">Note: {it.notes}</p> : null}
                    {it.kitchenStation ? <p className="text-xs text-stone-500">Station: {it.kitchenStation}</p> : null}
                  </div>
                  <p className="text-sm font-medium tabular-nums">{formatINR(it.lineTotal)}</p>
                </li>
              ))}
            </ul>
            <dl className="border-t border-stone-200 p-4 text-sm">
              <Row label="Subtotal" value={formatINR(t.subtotal)} />
              {Number(t.couponDiscount) > 0 ? <Row label={`Coupon ${o.couponCode ?? ""}`} value={`− ${formatINR(t.couponDiscount)}`} /> : null}
              {Number(t.loyaltyDiscount) > 0 ? <Row label={`Points (${o.loyalty.redeemed})`} value={`− ${formatINR(t.loyaltyDiscount)}`} /> : null}
              {Number(t.cgst) > 0 ? <Row label="CGST" value={formatINR(t.cgst)} /> : null}
              {Number(t.sgst) > 0 ? <Row label="SGST" value={formatINR(t.sgst)} /> : null}
              {Number(t.igst) > 0 ? <Row label="IGST" value={formatINR(t.igst)} /> : null}
              {Number(t.deliveryCharge) > 0 ? <Row label="Delivery" value={formatINR(t.deliveryCharge)} /> : null}
              {Number(t.roundOff) !== 0 ? <Row label="Round off" value={formatINR(t.roundOff)} /> : null}
              <Row label="Total" value={formatINR(t.total)} strong />
              <Row label="Paid" value={formatINR(t.paid)} />
              {Number(t.refunded) > 0 ? <Row label="Refunded" value={formatINR(t.refunded)} /> : null}
            </dl>
          </section>

          <section className="card p-4">
            <h2 className="mb-3 font-semibold">Payments</h2>
            {o.payments.length === 0 ? <p className="text-sm text-stone-500">No payment attempts.</p> : null}
            <ul className="space-y-2 text-sm">
              {o.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2">
                  <span>
                    {p.provider === "CASH_ON_DELIVERY" ? "Cash" : `Razorpay${p.method ? ` (${p.method})` : ""}`}
                    {p.razorpayPaymentId ? <span className="text-xs text-stone-500"> · {p.razorpayPaymentId}</span> : null}
                    {p.failureReason ? <span className="block text-xs text-red-700">{p.failureReason}</span> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <Pill tone={p.status === "CAPTURED" ? "green" : p.status === "FAILED" ? "red" : "stone"}>{p.status.toLowerCase()}</Pill>
                    <span className="tabular-nums">{formatINR(p.amount)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {o.refunds.length ? (
              <>
                <h3 className="mt-4 mb-2 text-sm font-semibold">Refunds</h3>
                <ul className="space-y-1 text-sm">
                  {o.refunds.map((r, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span>
                        {r.reason} <span className="text-xs text-stone-500">· {formatDateTime(r.createdAt)}</span>
                      </span>
                      <span className="tabular-nums">
                        {formatINR(r.amount)} <Pill>{r.status.toLowerCase()}</Pill>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        </div>

        <div className="space-y-4">
          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">Customer</h2>
            {can(PERMISSIONS.CUSTOMERS_VIEW) ? (
              <Link href={`/customers/${o.customer.id}`} className="font-medium text-brand-700 hover:underline">
                {o.customer.fullName ?? "Unnamed customer"}
              </Link>
            ) : (
              <p className="font-medium">{o.customer.fullName ?? "Unnamed customer"}</p>
            )}
            <p>{formatPhone(o.customer.phone)}</p>
            {o.customer.email ? <p className="text-stone-600">{o.customer.email}</p> : null}
            <p className="mt-2">
              Payment: {o.paymentProvider === "CASH_ON_DELIVERY" ? "Cash" : "Online"} · {PAYMENT_STATUS_LABEL[o.paymentStatus]}
            </p>
          </section>

          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">{o.fulfillmentType === "DELIVERY" ? "Deliver to" : "Pickup"}</h2>
            {o.deliveryAddress ? (
              <address className="not-italic">
                <p className="font-medium">{o.deliveryAddress.recipientName}</p>
                <p>{formatPhone(o.deliveryAddress.phone)}</p>
                <p>
                  {o.deliveryAddress.addressLine1}
                  {o.deliveryAddress.addressLine2 ? `, ${o.deliveryAddress.addressLine2}` : ""}
                </p>
                {o.deliveryAddress.landmark ? <p>Near {o.deliveryAddress.landmark}</p> : null}
                <p>
                  {o.deliveryAddress.city}, {o.deliveryAddress.state} {o.deliveryAddress.pincode}
                </p>
                {o.distanceKm ? <p className="text-stone-500">{Number(o.distanceKm).toFixed(1)} km from the store</p> : null}
              </address>
            ) : (
              <p>Customer collects from the store.</p>
            )}
            {o.scheduledFor ? (
              <p className="mt-2 font-medium">
                Wanted: {formatDateTime(o.scheduledFor)}
                {o.slot ? ` (${o.slot})` : ""}
              </p>
            ) : (
              <p className="mt-2">As soon as possible</p>
            )}
            {o.deliveryPartner ? (
              <p className="mt-2">
                Delivery person: {o.deliveryPartner.name}
                {o.deliveryPartner.phone ? `, ${formatPhone(o.deliveryPartner.phone)}` : ""}
              </p>
            ) : null}
            {o.notes ? <p className="mt-2 rounded bg-amber-50 p-2 text-amber-900">Customer note: {o.notes}</p> : null}
          </section>

          <section className="card p-4 text-sm">
            <h2 className="mb-2 font-semibold">History</h2>
            <ol className="space-y-2" data-testid="order-history">
              {o.history.map((h, i) => (
                <li key={i}>
                  <p className="font-medium">{orderStatusLabel(h.to, o.fulfillmentType)}</p>
                  <p className="text-xs text-stone-500">
                    {formatDateTime(h.at)}
                    {h.by ? ` · ${h.by}` : ""}
                  </p>
                  {h.note ? <p className="text-xs text-stone-600">{h.note}</p> : null}
                </li>
              ))}
            </ol>
            {o.tracking.cancelled ? <p className="mt-2 text-red-800">Cancelled: {o.tracking.cancelled.reason ?? "no reason given"}</p> : null}
          </section>
        </div>
      </div>
    </>
  );
}
