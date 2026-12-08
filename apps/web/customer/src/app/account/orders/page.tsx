"use client";
import { formatDateTime, formatINR, orderStatusLabel } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { StatusBadge } from "./status-badge";

export default function OrdersPage() {
  const [tab, setTab] = useState<"active" | "past">("active");
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({ queryKey: ["orders", tab, page], queryFn: () => api.orders.list({ status: tab, page, pageSize: 10 }), refetchInterval: tab === "active" ? 30_000 : false });
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold text-choco-700">Your orders</h1>
      <div className="flex gap-2" role="tablist">
        {(["active", "past"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} type="button" onClick={() => (setTab(t), setPage(1))} className={`chip ${tab === t ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`}>
            {t === "active" ? "Ongoing" : "Past orders"}
          </button>
        ))}
      </div>
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-stone-100" /> : null}
      {data && !data.data.length ? (
        <div className="rounded-xl bg-cream-100 p-6 text-center text-stone-600">
          {tab === "active" ? "No ongoing orders." : "No past orders yet."}{" "}
          <Link href="/menu/bakery" className="font-medium text-brand-700 underline">
            Start an order
          </Link>
        </div>
      ) : null}
      <ul className="space-y-3">
        {data?.data.map((o) => (
          <li key={o.id}>
            <Link href={`/account/orders/${o.id}`} className="card block space-y-1 p-4 hover:border-brand-300" data-testid="order-row">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold">#{o.orderNumber}</span>
                <StatusBadge status={o.status} label={orderStatusLabel(o.status, o.fulfillmentType)} />
              </div>
              <p className="truncate text-sm text-stone-600">{o.summary}</p>
              <p className="flex justify-between text-sm text-stone-500">
                <span>
                  {formatDateTime(o.createdAt)} · {o.fulfillmentType === "PICKUP" ? "Pickup" : "Delivery"}
                </span>
                <span className="font-semibold text-stone-800">{formatINR(o.total)}</span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
      {data && data.meta.totalPages > 1 ? (
        <div className="flex justify-center gap-2">
          <button type="button" className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button type="button" className="btn-outline" disabled={page >= data.meta.totalPages} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
