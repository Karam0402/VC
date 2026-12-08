"use client";
import { formatDateTime, formatINR, type DashboardTotals } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth";
import { DailyColumns, MeterList, SplitBar } from "@/components/charts";
import { Icon, type IconName } from "@/components/icons";
import { NoAccess } from "@/components/shell";
import { ErrorText, PageHeader, Skeleton, StatusBadge } from "@/components/ui";
import { admin } from "@/lib/api";
import { allowed, NAV } from "@/lib/nav";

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
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}
function minusDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function Delta({ now, before, money }: { now: number; before: number; money?: boolean }) {
  if (!before) return <span className="text-xs text-stone-500">No earlier period to compare</span>;
  const pct = ((now - before) / before) * 100;
  const up = pct >= 0;
  return (
    <span className="text-xs text-stone-500">
      <span className={`mr-1 inline-flex items-center rounded-full px-1.5 py-0.5 font-semibold ${up ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
        <span aria-hidden>{up ? "▲" : "▼"}</span>&nbsp;{Math.abs(pct).toFixed(0)}%
      </span>
      vs previous ({money ? formatINR(before) : before})
    </span>
  );
}

const TONE = {
  brand: "bg-brand-50 text-brand-600 ring-brand-100",
  blue: "bg-blue-50 text-blue-600 ring-blue-100",
  green: "bg-emerald-50 text-emerald-600 ring-emerald-100",
  violet: "bg-violet-50 text-violet-600 ring-violet-100",
  red: "bg-rose-50 text-rose-600 ring-rose-100",
} as const;

function Tile({ label, value, children, testId, icon, tone }: { label: string; value: string; children?: React.ReactNode; testId?: string; icon: IconName; tone: keyof typeof TONE }) {
  return (
    <div className="card p-5" data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-stone-500">{label}</p>
        <span className={`grid size-9 place-items-center rounded-lg ring-1 ${TONE[tone]}`}>
          <Icon name={icon} className="size-[18px]" />
        </span>
      </div>
      <p className="mt-2 text-[28px] leading-none font-semibold tracking-tight tabular-nums text-stone-900">{value}</p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Kpis({ t, p }: { t: DashboardTotals; p: DashboardTotals }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <Tile icon="rupee" tone="brand" label="Net sales" value={formatINR(t.net)} testId="kpi-net">
        <Delta now={Number(t.net)} before={Number(p.net)} money />
      </Tile>
      <Tile icon="cart" tone="blue" label="Orders" value={String(t.orders)} testId="kpi-orders">
        <Delta now={t.orders} before={p.orders} />
      </Tile>
      <Tile icon="receipt" tone="violet" label="Average order" value={formatINR(t.avgOrderValue)}>
        <Delta now={Number(t.avgOrderValue)} before={Number(p.avgOrderValue)} money />
      </Tile>
      <Tile icon="userPlus" tone="green" label="New customers" value={String(t.newCustomers)}>
        <Delta now={t.newCustomers} before={p.newCustomers} />
      </Tile>
      <Tile icon="undo" tone="red" label="Cancelled · refunded" value={`${t.cancelled} · ${formatINR(t.refunds) || "₹0"}`} />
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
  const { data: d, isLoading, error } = useQuery({ queryKey: ["dashboard", query], queryFn: () => admin.dashboard(query), refetchInterval: 60_000, enabled: can("dashboard.view") });
  if (!can("dashboard.view")) return <FirstAllowedPage />;

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" sub={d ? `${d.notes[0]}` : undefined}>
        <div className="flex gap-1 rounded-lg bg-stone-200/60 p-1" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)} className={`h-8 rounded-md px-3 text-sm font-medium transition ${range === r.key ? "bg-white text-stone-900 shadow-sm ring-1 ring-stone-200" : "text-stone-600 hover:text-stone-900"}`}>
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

          <div className="card flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4" data-testid="live-orders">
            <span className="flex items-center gap-2 text-sm font-semibold text-stone-900"><span aria-hidden className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-emerald-500" /></span>Right now</span>
            {LIVE_STEPS.map((s) => (
              <Link key={s} href={`/orders?status=${s}`} className="flex items-center gap-2 text-sm hover:underline">
                <StatusBadge status={s} />
                <span className="font-semibold tabular-nums">{d.liveOrders[s] ?? 0}</span>
              </Link>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <DailyColumns title="Net sales per day" points={d.series.map((p) => ({ date: p.date, value: Number(p.sales) }))} format={(n) => formatINR(Math.round(n)) || "₹0"} testId="chart-sales" />
            <DailyColumns title="Orders per day" points={d.series.map((p) => ({ date: p.date, value: p.orders }))} format={(n) => String(Math.round(n))} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <section className="card p-5 lg:col-span-1">
              <h2 className="mb-3 text-[15px] font-semibold text-stone-900">Top products by sales</h2>
              {d.topProducts.length ? <MeterList rows={d.topProducts.map((p) => ({ name: p.name, value: Number(p.revenue), sub: `${p.quantity} sold` }))} format={(n) => formatINR(n)} /> : <p className="text-sm text-stone-500">No sales yet.</p>}
            </section>
            <section className="card space-y-5 p-5">
              <div>
                <h2 className="mb-2 text-[15px] font-semibold text-stone-900">Payment method</h2>
                <SplitBar parts={d.byPaymentMethod.map((x) => ({ name: PAYMENT[x.key] ?? x.key, value: Number(x.sales) }))} format={(n) => formatINR(n)} />
              </div>
              <div>
                <h2 className="mb-2 text-[15px] font-semibold text-stone-900">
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
                <h2 className="mb-2 text-[15px] font-semibold text-stone-900">Where orders come from</h2>
                <SplitBar parts={d.byChannel.map((x) => ({ name: CHANNEL[x.key] ?? x.key, value: x.orders }))} format={(n) => `${n} order${n === 1 ? "" : "s"}`} />
              </div>
            </section>
            <section className="card p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-semibold text-stone-900">Orders to handle</h2>
                <Link href="/orders" className="text-sm text-brand-700 hover:underline">
                  All orders
                </Link>
              </div>
              {d.queue.length ? (
                <ul className="divide-y divide-stone-100">
                  {d.queue.map((o) => (
                    <li key={o.id}>
                      <Link href={`/orders/${o.id}`} className="flex items-center justify-between gap-2 py-2 text-sm hover:bg-stone-50">
                        <span>
                          <span className="font-medium">#{o.orderNumber.split("/").at(-1)}</span> <span className="text-stone-500">{o.customer ?? ""}</span>
                          <span className="block text-xs text-stone-500">{o.scheduledFor ? `For ${formatDateTime(o.scheduledFor)}` : `Placed ${formatDateTime(o.placedAt)}`}</span>
                        </span>
                        <StatusBadge status={o.status} fulfillment={o.fulfillmentType} />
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

/** Staff without the dashboard (kitchen, bakers, cashiers) start on My day: check in, see shifts and tasks, and jump to their work. */
function FirstAllowedPage() {
  const { perms } = useAuth();
  const router = useRouter();
  const first = NAV.find((n) => n.href === "/my-day") ?? NAV.find((n) => n.href !== "/" && allowed(n, perms));
  useEffect(() => {
    if (first) router.replace(first.href);
  }, [first, router]);
  return first ? null : <NoAccess />;
}
