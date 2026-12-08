"use client";
import { formatDateTime, formatINR, orderStatusLabel, PAYMENT_STATUS_LABEL, type OrderStatus } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, PageHeader, Pager, Pill, Skeleton, StatusBadge } from "@/components/ui";
import { admin } from "@/lib/api";
import { exportPages } from "@/lib/csv";

const TABS: Array<{ key: OrderStatus | ""; label: string }> = [
  { key: "", label: "All" },
  { key: "PLACED", label: "New" },
  { key: "CONFIRMED", label: orderStatusLabel("CONFIRMED") },
  { key: "ACCEPTED", label: orderStatusLabel("ACCEPTED") },
  { key: "PREPARING", label: orderStatusLabel("PREPARING") },
  { key: "READY_FOR_PICKUP", label: "Ready" },
  { key: "OUT_FOR_DELIVERY", label: orderStatusLabel("OUT_FOR_DELIVERY") },
  { key: "DELIVERED", label: "Completed" },
  { key: "CANCELLED", label: orderStatusLabel("CANCELLED") },
  { key: "PENDING_PAYMENT", label: "Awaiting payment" },
];

function OrdersInner() {
  const params = useSearchParams();
  const router = useRouter();
  const status = (params.get("status") ?? "") as OrderStatus | "";
  const fulfillment = params.get("type") ?? "";
  const date = params.get("date") ?? "";
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [q, setQ] = useState(search);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [status, fulfillment, date, q]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/orders${next.size ? `?${next}` : ""}`);
  };

  const list = useQuery({
    queryKey: ["admin-orders", { status, fulfillment, date, q, page }],
    queryFn: () => admin.orders.list({ status: status || undefined, fulfillmentType: fulfillment || undefined, date: date || undefined, q: q || undefined, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });

  const exportCsv = useMutation({
    mutationFn: () =>
      exportPages(
        (p) => admin.orders.list({ status: status || undefined, fulfillmentType: fulfillment || undefined, date: date || undefined, q: q || undefined, page: p, pageSize: 100 }),
        ["Order", "Placed", "Status", "Type", "Customer", "Phone", "Payment", "Payment status", "Items", "Scheduled for", "Total (INR)"],
        (o) => [o.orderNumber, formatDateTime(o.createdAt), orderStatusLabel(o.status, o.fulfillmentType), o.fulfillmentType === "DELIVERY" ? "Delivery" : "Pickup", o.customer.fullName, o.customer.phone, o.paymentProvider === "CASH_ON_DELIVERY" ? "Cash" : "Online", PAYMENT_STATUS_LABEL[o.paymentStatus], o.items, o.scheduledFor ? formatDateTime(o.scheduledFor) : "", o.total],
        `orders-${new Date().toISOString().slice(0, 10)}.csv`,
      ),
  });

  return (
    <>
      <PageHeader title="Orders" sub="Refreshes every 15 seconds.">
        <button type="button" className="btn-outline" onClick={() => exportCsv.mutate()} disabled={exportCsv.isPending}>
          {exportCsv.isPending ? "Exporting…" : "Export CSV"}
        </button>
      </PageHeader>
      <ErrorText error={exportCsv.error} />
      <div className="mb-3 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Order status">
        {TABS.map((t) => (
          <button key={t.key || "all"} type="button" role="tab" aria-selected={status === t.key} className={`chip whitespace-nowrap ${status === t.key ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300 bg-white"}`} onClick={() => setParam("status", t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" type="search" placeholder="Order number, phone or name" aria-label="Search orders" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-auto" aria-label="Delivery or pickup" value={fulfillment} onChange={(e) => setParam("type", e.target.value)}>
          <option value="">Delivery and pickup</option>
          <option value="DELIVERY">Delivery</option>
          <option value="PICKUP">Pickup</option>
        </select>
        <input className="input w-auto" type="date" aria-label="Date" value={date} onChange={(e) => setParam("date", e.target.value)} />
      </div>

      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Order</th>
                <th className="th">Customer</th>
                <th className="th">Status</th>
                <th className="th">Payment</th>
                <th className="th">When</th>
                <th className="th text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((o) => (
                <tr key={o.id} className="border-t border-stone-100 hover:bg-stone-50" data-testid="order-row">
                  <td className="td">
                    <Link href={`/orders/${o.id}`} className="font-semibold text-brand-700 hover:underline">
                      {o.orderNumber}
                    </Link>
                    <div className="text-xs text-stone-500">
                      {o.fulfillmentType === "DELIVERY" ? "Delivery" : "Pickup"} · {o.items} item{o.items === 1 ? "" : "s"}
                    </div>
                  </td>
                  <td className="td">
                    <div>{o.customer.fullName ?? "Guest"}</div>
                    <div className="text-xs text-stone-500">{o.customer.phone}</div>
                  </td>
                  <td className="td">
                    <StatusBadge status={o.status} fulfillment={o.fulfillmentType} />
                  </td>
                  <td className="td">
                    <Pill tone={o.paymentStatus === "PAID" ? "green" : o.paymentStatus === "FAILED" ? "red" : "stone"}>{PAYMENT_STATUS_LABEL[o.paymentStatus]}</Pill>
                    <div className="text-xs text-stone-500">{o.paymentProvider === "CASH_ON_DELIVERY" ? "Cash" : "Online"}</div>
                  </td>
                  <td className="td text-xs">
                    <div>Placed {formatDateTime(o.createdAt)}</div>
                    {o.scheduledFor ? <div className="text-stone-500">For {formatDateTime(o.scheduledFor)}{o.slot ? ` (${o.slot})` : ""}</div> : null}
                  </td>
                  <td className="td text-right font-medium tabular-nums">{formatINR(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>No orders match these filters.</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}
    </>
  );
}

export default function OrdersPage() {
  const { can } = useAuth();
  if (!can(PERMISSIONS.ORDERS_VIEW)) return <NoAccess />;
  return (
    <Suspense fallback={<Skeleton h="h-80" />}>
      <OrdersInner />
    </Suspense>
  );
}
