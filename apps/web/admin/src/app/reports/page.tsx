"use client";
import { ApiError, formatINR, type Report, type ReportCell, type ReportCellType, type ReportFormat, type ReportGroupBy, type ReportSection } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { DailyColumns, MeterList } from "@/components/charts";
import { NoAccess } from "@/components/shell";
import { ErrorText, PageHeader, Skeleton } from "@/components/ui";
import { saveBlob } from "@/lib/download";
import { istToday } from "@/lib/ops";
import { addDays, reports } from "@/lib/people";

/** Reports whose first section is a time series get a column chart; the rest rank their rows. */
const SERIES: Record<string, { section: number; column: string; title: string }> = {
  sales: { section: 0, column: "net", title: "Net sales" },
  expenses: { section: 1, column: "amount", title: "Expenses before GST" },
};
const RANKED: Record<string, { section: number; column: string; label: string; title: string }> = {
  channels: { section: 0, column: "gross", label: "name", title: "Sales by channel" },
  products: { section: 0, column: "net", label: "product", title: "Top products by sales before GST" },
  categories: { section: 1, column: "net", label: "name", title: "Top categories" },
  payments: { section: 0, column: "net", label: "method", title: "Net received by method" },
  customers: { section: 0, column: "spend", label: "name", title: "Top customers by spend" },
  wastage: { section: 0, column: "cost", label: "reason", title: "Wastage cost by reason" },
  inventory: { section: 0, column: "value", label: "name", title: "Most valuable stock" },
  purchases: { section: 0, column: "total", label: "name", title: "Bought from each supplier" },
};
const NO_PERIOD = new Set(["inventory"]);
const GROUPED = new Set(["sales", "expenses"]);

function monthStart(d: string) {
  return `${d.slice(0, 8)}01`;
}
function lastMonth(d: string): [string, string] {
  const end = addDays(monthStart(d), -1);
  return [monthStart(end), end];
}

const PRESETS: Array<{ key: string; label: string; range: () => [string, string] }> = [
  { key: "today", label: "Today", range: () => [istToday(), istToday()] },
  { key: "7", label: "Last 7 days", range: () => [istToday(-6), istToday()] },
  { key: "month", label: "This month", range: () => [monthStart(istToday()), istToday()] },
  { key: "last-month", label: "Last month", range: () => lastMonth(istToday()) },
  { key: "30", label: "Last 30 days", range: () => [istToday(-29), istToday()] },
  { key: "fy", label: "This financial year", range: () => {
    const t = istToday();
    const y = Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 4 ? 1 : 0);
    return [`${y}-04-01`, t];
  } },
];

function fmt(v: ReportCell | undefined, type: ReportCellType): string {
  if (v === null || v === undefined || v === "") return type === "text" ? "" : "—";
  if (type === "money") return formatINR(v);
  if (type === "percent") return `${Number(v).toFixed(1)}%`;
  if (type === "number") return Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 });
  if (type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return String(v);
}
const inr = (n: number) => formatINR(n);
const short = (n: number) => (Math.abs(n) >= 1e5 ? `₹${(n / 1e5).toFixed(n >= 1e6 ? 0 : 1)}L` : Math.abs(n) >= 1e3 ? `₹${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : `₹${Math.round(n)}`);

export default function ReportsPage() {
  const { can } = useAuth();
  const [key, setKey] = useState("sales");
  const [preset, setPreset] = useState("7");
  const [[from, to], setRange] = useState<[string, string]>(() => [istToday(-6), istToday()]);
  const [groupBy, setGroupBy] = useState<ReportGroupBy>("day");
  const [downloading, setDownloading] = useState<ReportFormat | null>(null);
  const [downloadError, setDownloadError] = useState<unknown>(null);

  // Deep links from alerts: /reports?key=sales&from=…&to=…
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("key")) setKey(p.get("key")!);
    if (p.get("from") && p.get("to")) {
      setRange([p.get("from")!, p.get("to")!]);
      setPreset("custom");
    }
  }, []);

  const list = useQuery({ queryKey: ["reports"], queryFn: () => reports.list(), enabled: can(PERMISSIONS.REPORTS_VIEW) });
  const report = useQuery({ queryKey: ["report", key, from, to, groupBy], queryFn: () => reports.get(key, { from, to, groupBy }), enabled: can(PERMISSIONS.REPORTS_VIEW) && from <= to });
  if (!can(PERMISSIONS.REPORTS_VIEW)) return <NoAccess />;
  const items = list.data?.data ?? [];
  const info = items.find((r) => r.key === key);
  const canExport = list.data?.meta.canExport ?? false;

  const download = async (format: ReportFormat) => {
    setDownloading(format);
    setDownloadError(null);
    try {
      saveBlob(await reports.download(key, { from, to, groupBy, format }), `${key}-${from}-to-${to}.${format}`);
    } catch (e) {
      setDownloadError(e);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <>
      <PageHeader title="Reports" sub="Sales, profit, GST, stock and staff, for any period" />
      <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Reports" className="card h-fit p-2">
          {list.isPending ? <Skeleton h="h-64" /> : null}
          <ul className="space-y-0.5">
            {items.map((r) => (
              <li key={r.key}>
                <button type="button" onClick={() => setKey(r.key)} aria-current={r.key === key ? "page" : undefined} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${r.key === key ? "bg-brand-50 font-medium text-brand-700" : "text-stone-700 hover:bg-stone-100"}`}>
                  {r.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="card flex flex-wrap items-end gap-3 p-3">
            {NO_PERIOD.has(key) ? (
              <p className="text-sm text-stone-600">Stock value is always as of now.</p>
            ) : (
              <>
                <div>
                  <label className="label" htmlFor="rp-preset">
                    Period
                  </label>
                  <select
                    id="rp-preset"
                    className="input"
                    value={preset}
                    onChange={(e) => {
                      setPreset(e.target.value);
                      const p = PRESETS.find((x) => x.key === e.target.value);
                      if (p) setRange(p.range());
                    }}
                  >
                    {PRESETS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                    <option value="custom">Custom dates</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="rp-from">
                    From
                  </label>
                  <input id="rp-from" type="date" className="input" value={from} max={to} onChange={(e) => (setRange([e.target.value, to]), setPreset("custom"))} />
                </div>
                <div>
                  <label className="label" htmlFor="rp-to">
                    To
                  </label>
                  <input id="rp-to" type="date" className="input" value={to} min={from} max={istToday()} onChange={(e) => (setRange([from, e.target.value]), setPreset("custom"))} />
                </div>
                {GROUPED.has(key) ? (
                  <div>
                    <label className="label" htmlFor="rp-group">
                      Show by
                    </label>
                    <select id="rp-group" className="input" value={groupBy} onChange={(e) => setGroupBy(e.target.value as ReportGroupBy)}>
                      <option value="day">Day</option>
                      <option value="week">Week</option>
                      <option value="month">Month</option>
                    </select>
                  </div>
                ) : null}
              </>
            )}
            {canExport ? (
              <div className="ml-auto flex gap-1.5" role="group" aria-label="Download">
                {(["csv", "xlsx", "pdf"] as const).map((f) => (
                  <button key={f} type="button" className="btn-outline" disabled={downloading !== null || !report.data} onClick={() => void download(f)}>
                    {downloading === f ? "Preparing…" : f === "xlsx" ? "Excel" : f.toUpperCase()}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <ErrorText error={report.error ?? downloadError} />
          {report.isPending ? (
            <Skeleton h="h-96" />
          ) : report.data ? (
            <ReportView report={report.data} description={info?.description} />
          ) : report.error instanceof ApiError && report.error.status === 403 ? (
            <NoAccess />
          ) : null}
        </div>
      </div>
    </>
  );
}

function ReportView({ report: r, description }: { report: Report; description?: string }) {
  const series = SERIES[r.key];
  const ranked = RANKED[r.key];
  const chartRows = ranked ? (r.sections[ranked.section]?.rows ?? []).map((row) => ({ name: String(row[ranked.label] ?? ""), value: Number(row[ranked.column] ?? 0) })).filter((x) => x.value > 0).slice(0, 8) : [];
  return (
    <div className="space-y-4" data-testid="report">
      <div>
        <h2 className="text-lg font-semibold">{r.title}</h2>
        <p className="text-sm text-stone-500">
          {description} {r.branch ? `· ${r.branch}` : ""}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {r.summary.map((s) => (
          <div key={s.label} className="card p-4">
            <dt className="text-xs text-stone-500">{s.label}</dt>
            <dd className={`mt-1 text-xl font-semibold tabular-nums ${s.type === "money" && Number(s.value) < 0 ? "text-red-700" : ""}`} data-testid="report-stat">
              {fmt(s.value, s.type)}
            </dd>
            {s.hint ? <dd className="mt-0.5 text-xs text-stone-500">{s.hint}</dd> : null}
          </div>
        ))}
      </dl>
      {series && r.sections[series.section]?.rows.length ? (
        <DailyColumns title={series.title} points={r.sections[series.section]!.rows.map((row) => ({ date: String(row.key), value: Number(row[series.column] ?? 0) }))} format={short} testId="report-chart" />
      ) : null}
      {ranked && chartRows.length > 1 ? (
        <section className="card p-4" aria-label={ranked.title}>
          <h3 className="mb-3 text-sm font-semibold">{ranked.title}</h3>
          <MeterList rows={chartRows} format={inr} />
        </section>
      ) : null}
      {r.sections.map((s) => (
        <SectionTable key={s.title} section={s} statement={r.key === "profit-loss"} />
      ))}
      {r.notes.length ? (
        <ul className="space-y-1 text-xs text-stone-500">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SectionTable({ section: s, statement }: { section: ReportSection; statement: boolean }) {
  const [all, setAll] = useState(false);
  const LIMIT = 50;
  const rows = all ? s.rows : s.rows.slice(0, LIMIT);
  const right = (t: ReportCellType) => t !== "text" && t !== "date";
  return (
    <section className="card overflow-x-auto" aria-label={s.title}>
      <h3 className="px-4 pt-3 text-sm font-semibold">{s.title}</h3>
      <table className="w-full text-sm">
        <thead>
          <tr>
            {s.columns.map((c) => (
              <th key={c.key} className={`th ${right(c.type) ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const bold = statement && row.bold === 1;
            return (
              <tr key={String(row.key ?? i)} className={`border-t border-stone-100 ${bold ? "bg-stone-50 font-semibold" : ""}`}>
                {s.columns.map((c) => (
                  <td key={c.key} className={`td ${right(c.type) ? "text-right tabular-nums" : ""} ${c.type === "money" && Number(row[c.key]) < 0 && !statement ? "text-red-700" : ""}`}>
                    {fmt(row[c.key], c.type)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {s.totals ? (
          <tfoot>
            <tr className="border-t-2 border-stone-200 font-semibold">
              {s.columns.map((c) => (
                <td key={c.key} className={`td ${right(c.type) ? "text-right tabular-nums" : ""}`}>
                  {fmt(s.totals![c.key], c.type)}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
      {s.rows.length === 0 ? <p className="px-4 pb-4 text-sm text-stone-500">Nothing in this period.</p> : null}
      {s.rows.length > LIMIT ? (
        <button type="button" className="mx-4 mb-3 text-sm text-brand-700 underline" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${s.rows.length} rows`}
        </button>
      ) : null}
    </section>
  );
}
