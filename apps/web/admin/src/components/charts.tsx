"use client";
import { useId, useState } from "react";

/** "Mon 8" style tick from an ISO date (IST calendar day). */
function tick(date: string, days: number) {
  const d = new Date(`${date}T12:00:00+05:30`);
  return days <= 8 ? d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", timeZone: "Asia/Kolkata" }) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

function niceMax(v: number) {
  if (v <= 2) return 2; // keeps the half-way gridline a whole number for counts
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/**
 * Single-series column chart over days: one hue, thin columns with 4px rounded tops on a zero baseline,
 * 2px gaps, recessive grid, hover/focus tooltip per column, and a table view for screen readers and exact reading.
 */
export function DailyColumns({ title, points, format, testId }: { title: string; points: Array<{ date: string; value: number }>; format: (n: number) => string; testId?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const W = 640;
  const H = 200;
  const pad = { l: 56, r: 8, t: 12, b: 28 };
  const max = niceMax(Math.max(...points.map((p) => p.value), 0));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const slot = iw / Math.max(points.length, 1);
  const bw = Math.max(2, Math.min(28, slot - 2));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const every = Math.ceil(points.length / 10);
  const h = hover !== null ? points[hover] : null;

  return (
    <figure className="viz-root card p-5" data-testid={testId}>
      <figcaption className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-(--text-primary)">{title}</span>
        <button type="button" className="text-xs text-stone-500 underline" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </figcaption>
      {asTable ? (
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Day</th>
              <th className="th text-right">{title}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date} className="border-t border-stone-100">
                <td className="td">{tick(p.date, 2)}</td>
                <td className="td text-right tabular-nums">{format(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-labelledby={id} onMouseLeave={() => setHover(null)}>
            <title id={id}>{`${title}: ${points.map((p) => `${tick(p.date, 2)} ${format(p.value)}`).join(", ")}`}</title>
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="var(--grid)" strokeWidth={1} />
                <text x={pad.l - 6} y={y(max * f) + 4} textAnchor="end" fontSize={11} fill="var(--text-secondary)">
                  {format(max * f)}
                </text>
              </g>
            ))}
            {points.map((p, i) => {
              const x = pad.l + i * slot + (slot - bw) / 2;
              const top = y(p.value);
              const hgt = pad.t + ih - top;
              const r = Math.min(4, bw / 2, hgt);
              return (
                <g key={p.date}>
                  {hgt > 0 ? (
                    <path
                      d={`M${x},${pad.t + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${pad.t + ih} Z`}
                      fill="var(--series-1)"
                      opacity={hover === null || hover === i ? 1 : 0.45}
                    />
                  ) : null}
                  {/* Hit target: the whole column slot, bigger than the mark. */}
                  <rect x={pad.l + i * slot} y={pad.t} width={slot} height={ih} fill="transparent" tabIndex={0} role="img" aria-label={`${tick(p.date, 2)}: ${format(p.value)}`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
                  {i % every === 0 ? (
                    <text x={pad.l + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--text-secondary)">
                      {tick(p.date, points.length)}
                    </text>
                  ) : null}
                </g>
              );
            })}
            <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} stroke="var(--text-secondary)" strokeWidth={1} />
          </svg>
          {h && hover !== null ? (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-md border border-stone-200 bg-white px-2 py-1 text-xs shadow"
              style={{ left: `${((pad.l + hover * slot + slot / 2) / W) * 100}%`, top: `${(y(h.value) / H) * 100}%` }}
            >
              <span className="block text-(--text-secondary)">{tick(h.date, 2)}</span>
              <span className="font-semibold text-(--text-primary) tabular-nums">{format(h.value)}</span>
            </div>
          ) : null}
        </div>
      )}
    </figure>
  );
}

/** Ranked rows: name, an aligned bar against the top value, and the figure. */
export function MeterList({ rows, format }: { rows: Array<{ name: string; value: number; sub?: string }>; format: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="viz-root space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-sm">
          <span className="truncate text-(--text-primary)">{r.name}</span>
          <span className="text-right font-medium tabular-nums">
            {format(r.value)}
            {r.sub ? <span className="ml-1 text-xs font-normal text-(--text-secondary)">{r.sub}</span> : null}
          </span>
          <span className="col-span-2 h-1.5 rounded-full bg-stone-100">
            <span className="block h-1.5 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: "var(--series-1)" }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Thin part-to-whole bar (max three parts, fixed slot order) with a list carrying the names and figures. */
export function SplitBar({ parts, format }: { parts: Array<{ name: string; value: number }>; format: (n: number) => string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const colors = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
  if (!total) return <p className="text-sm text-stone-500">No sales in this period.</p>;
  return (
    <div className="viz-root space-y-2">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {parts.map((p, i) => (p.value > 0 ? <span key={p.name} style={{ width: `${(p.value / total) * 100}%`, background: colors[i] }} /> : null))}
      </div>
      <ul className="space-y-1 text-sm">
        {parts.map((p, i) => (
          <li key={p.name} className="flex items-center gap-2">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: colors[i] }} />
            <span className="flex-1 text-(--text-primary)">{p.name}</span>
            <span className="tabular-nums">{format(p.value)}</span>
            <span className="w-10 text-right text-xs text-(--text-secondary) tabular-nums">{Math.round((p.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
