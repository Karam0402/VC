"use client";
import {
  formatDateTime,
  formatINR,
  type DashboardTotals,
} from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuth } from "@/components/auth";
import { DailyColumns, MeterList, SplitBar } from "@/components/charts";
import { NoAccess } from "@/components/shell";
import { ErrorText, PageHeader, Skeleton, StatusBadge } from "@/components/ui";
import { admin } from "@/lib/api";

const RANGES = [
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
] as const;

const PAYMENT: Record<string, string> = {
  CASH_ON_DELIVERY: "Cash on delivery",
  RAZORPAY: "Online (Razorpay)",
  STORE: "At the counter",
};
const CHANNEL: Record<string, string> = {
  WEB: "Website",
  ANDROID: "Android app",
  IOS: "iPhone app",
  POS: "Counter (POS)",
};
const FULFILMENT: Record<string, string> = {
  PICKUP: "Pickup",
  DELIVERY: "Delivery",
  COUNTER: "Counter sale",
};
const LIVE_STEPS = [
  "PENDING_PAYMENT",
  "PLACED",
  "CONFIRMED",
  "ACCEPTED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
] as const;

function istToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
}
function minusDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function Delta({
  now,
  before,
  money,
}: {
  now: number;
  before: number;
  money?: boolean;
}) {
  if (!before)
    return <span className="text-xs text-stone-500">No earlier data</span>;
  const pct = ((now - before) / before) * 100;
  const up = pct >= 0;
  return (
    <span className="text-xs text-stone-600">
      <span aria-hidden>{up ? "▲" : "▼"}</span> {Math.abs(pct).toFixed(0)}% vs
      previous ({money ? formatINR(before) : before})
    </span>
  );
}

function Tile({
  label,
  value,
  children,
  testId,
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className="card p-4" data-testid={testId}>
      <p className="text-xs font-medium text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">
        {value}
      </p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function Kpis({ t, p }: { t: DashboardTotals; p: DashboardTotals }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Tile label="Net sales" value={formatINR(t.net)} testId="kpi-net">
        <Delta now={Number(t.net)} before={Number(p.net)} money />
      </Tile>
      <Tile label="Orders" value={String(t.orders)} testId="kpi-orders">
        <Delta now={t.orders} before={p.orders} />
      </Tile>
      <Tile label="Average order" value={formatINR(t.avgOrderValue)}>
        <Delta
          now={Number(t.avgOrderValue)}
          before={Number(p.avgOrderValue)}
          money
        />
      </Tile>
      <Tile label="New customers" value={String(t.newCustomers)}>
        <Delta now={t.newCustomers} before={p.newCustomers} />
      </Tile>
      <Tile
        label="Cancelled · refunded"
        value={`${t.cancelled} · ${formatINR(t.refunds) || "₹0"}`}
      />
    </div>
  );
}

export default function Overview() {
  const { can } = useAuth();
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("7");
  const days = RANGES.find((r) => r.key === range)!.days;
  const query = useMemo(() => {
    const to = istToday();
    return { from: minusDays(to, days - 1), to };
  }, [days]);
  const {
    data: d,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["dashboard", query],
    queryFn: () => admin.dashboard(query),
    refetchInterval: 60_000,
    enabled: can("dashboard.view"),
  });
  if (!can("dashboard.view")) return <NoAccess />;

  return (
    <div className="space-y-5">
      <PageHeader title="Overview" sub={d ? `${d.notes[0]}` : undefined}>
        <div className="flex gap-1" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => setRange(r.key)}
              className={`chip ${range === r.key ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300 bg-white"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </PageHeader>
      <ErrorText error={error} />
      {isLoading || !d ? (
        <Skeleton h="h-96" />
      ) : (
        <>
          <Kpis t={d.totals} p={d.previous} />

          <div
            className="card flex flex-wrap items-center gap-x-6 gap-y-2 p-4"
            data-testid="live-orders"
          >
            <span className="text-sm font-semibold">Right now</span>
            {LIVE_STEPS.map((s) => (
              <Link
                key={s}
                href={`/orders?status=${s}`}
                className="flex items-center gap-2 text-sm hover:underline"
              >
                <StatusBadge status={s} />
                <span className="font-semibold tabular-nums">
                  {d.liveOrders[s] ?? 0}
                </span>
              </Link>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DailyColumns
              title="Net sales per day"
              points={d.series.map((p) => ({
                date: p.date,
                value: Number(p.sales),
              }))}
              format={(n) => formatINR(Math.round(n)) || "₹0"}
              testId="chart-sales"
            />
            <DailyColumns
              title="Orders per day"
              points={d.series.map((p) => ({ date: p.date, value: p.orders }))}
              format={(n) => String(Math.round(n))}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="card p-4 lg:col-span-1">
              <h2 className="mb-3 text-sm font-semibold">
                Top products by sales
              </h2>
              {d.topProducts.length ? (
                <MeterList
                  rows={d.topProducts.map((p) => ({
                    name: p.name,
                    value: Number(p.revenue),
                    sub: `${p.quantity} sold`,
                  }))}
                  format={(n) => formatINR(n)}
                />
              ) : (
                <p className="text-sm text-stone-500">No sales yet.</p>
              )}
            </section>
            <section className="card space-y-5 p-4">
              <div>
                <h2 className="mb-2 text-sm font-semibold">Payment method</h2>
                <SplitBar
                  parts={d.byPaymentMethod.map((x) => ({
                    name: PAYMENT[x.key] ?? x.key,
                    value: Number(x.sales),
                  }))}
                  format={(n) => formatINR(n)}
                />
              </div>
              <div>
                <h2 className="mb-2 text-sm font-semibold">
                  Delivery or pickup
                </h2>
                <SplitBar
                  parts={d.byFulfillment.map((x) => ({
                    name: FULFILMENT[x.key] ?? x.key,
                    value: x.orders,
                  }))}
                  format={(n) => `${n} order${n === 1 ? "" : "s"}`}
                />
              </div>
              <div>
                <h2 className="mb-2 text-sm font-semibold">
                  Where orders come from
                </h2>
                <SplitBar
                  parts={d.byChannel.map((x) => ({
                    name: CHANNEL[x.key] ?? x.key,
                    value: x.orders,
                  }))}
                  format={(n) => `${n} order${n === 1 ? "" : "s"}`}
                />
              </div>
            </section>
            <section className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Orders to handle</h2>
                <Link
                  href="/orders"
                  className="text-sm text-brand-700 hover:underline"
                >
                  All orders
                </Link>
              </div>
              {d.queue.length ? (
                <ul className="divide-y divide-stone-100">
                  {d.queue.map((o) => (
                    <li key={o.id}>
                      <Link
                        href={`/orders/${o.id}`}
                        className="flex items-center justify-between gap-2 py-2 text-sm hover:bg-stone-50"
                      >
                        <span>
                          <span className="font-medium">
                            #{o.orderNumber.split("/").at(-1)}
                          </span>{" "}
                          <span className="text-stone-500">
                            {o.customer ?? ""}
                          </span>
                          <span className="block text-xs text-stone-500">
                            {o.scheduledFor
                              ? `For ${formatDateTime(o.scheduledFor)}`
                              : `Placed ${formatDateTime(o.placedAt)}`}
                          </span>
                        </span>
                        <StatusBadge
                          status={o.status}
                          fulfillment={o.fulfillmentType}
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-stone-500">Nothing waiting. 🎉</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
