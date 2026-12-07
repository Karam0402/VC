"use client";
import {
  formatINR,
  type PosShiftReport,
  type PosTotals,
} from "@erp/api-client";
import { METHOD_LABEL } from "@/lib/pos";

const money = (v: string) => formatINR(v) || "₹0";
const ist = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "numeric",
  minute: "2-digit",
  day: "numeric",
  month: "short",
});
export const istTime = (d: string | null | undefined) =>
  d ? ist.format(new Date(d)) : "";

function Row({
  label,
  value,
  strong,
  testId,
}: {
  label: string;
  value: string;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div
      className={`flex justify-between gap-4 py-1 text-sm ${strong ? "font-semibold" : ""}`}
    >
      <dt className="text-stone-600">{label}</dt>
      <dd className="tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

/** Sales totals shared by the shift (X/Z) report and the day close page. */
export function SalesTotals({ r }: { r: PosTotals }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <dl className="divide-y divide-stone-100">
        <Row label="Bills" value={String(r.bills)} testId="report-bills" />
        <Row label="Gross (before discounts)" value={money(r.gross)} />
        <Row label="Discounts" value={`− ${money(r.discounts)}`} />
        <Row label="Taxable value" value={money(r.taxable)} />
        <Row label="CGST" value={money(r.cgst)} />
        <Row label="SGST" value={money(r.sgst)} />
        {Number(r.igst) ? <Row label="IGST" value={money(r.igst)} /> : null}
        <Row
          label="Refunds"
          value={`− ${money(r.refunds.amount)} (${r.refunds.count})`}
        />
        <Row
          label="Net sales"
          value={money(r.netSales)}
          strong
          testId="report-net"
        />
        <Row
          label="Cancelled bills"
          value={`${r.cancelled.count} · ${money(r.cancelled.amount)}`}
        />
        {r.held ? (
          <Row label="Bills still on hold" value={String(r.held)} />
        ) : null}
      </dl>
      <div>
        <table className="w-full text-sm">
          <caption className="pb-1 text-left text-xs font-semibold tracking-wide text-stone-500 uppercase">
            Takings by payment
          </caption>
          <tbody className="divide-y divide-stone-100">
            {r.byMethod.length ? (
              r.byMethod.map((m) => (
                <tr key={m.method}>
                  <td className="py-1">{METHOD_LABEL[m.method] ?? m.method}</td>
                  <td className="py-1 text-right text-stone-500">{m.count}</td>
                  <td
                    className="py-1 text-right tabular-nums"
                    data-testid={`method-${m.method}`}
                  >
                    {money(m.amount)}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="py-1 text-stone-500">No payments yet</td>
              </tr>
            )}
          </tbody>
        </table>
        {r.topItems.length ? (
          <table className="mt-4 w-full text-sm">
            <caption className="pb-1 text-left text-xs font-semibold tracking-wide text-stone-500 uppercase">
              Best sellers
            </caption>
            <tbody className="divide-y divide-stone-100">
              {r.topItems.slice(0, 5).map((i) => (
                <tr key={i.name}>
                  <td className="py-1">{i.name}</td>
                  <td className="py-1 text-right text-stone-500">
                    × {i.quantity}
                  </td>
                  <td className="py-1 text-right tabular-nums">
                    {money(i.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </div>
  );
}

export function CashSummary({ c }: { c: PosShiftReport["cash"] }) {
  const v = c.variance === null ? null : Number(c.variance);
  return (
    <dl className="divide-y divide-stone-100 rounded-lg bg-stone-50 px-3">
      <Row label="Opening float" value={money(c.opening)} />
      <Row label="Cash sales (after change)" value={`+ ${money(c.sales)}`} />
      <Row label="Pay-ins" value={`+ ${money(c.payIns)}`} />
      <Row label="Pay-outs" value={`− ${money(c.payOuts)}`} />
      <Row label="Cash refunds" value={`− ${money(c.refunds)}`} />
      <Row
        label="Expected in drawer"
        value={money(c.expected)}
        strong
        testId="cash-expected"
      />
      {c.counted !== null ? (
        <Row label="Counted" value={money(c.counted)} />
      ) : null}
      {v !== null ? (
        <Row
          label={v === 0 ? "Drawer matches" : v > 0 ? "Over by" : "Short by"}
          value={money(String(Math.abs(v)))}
          strong
          testId="cash-variance"
        />
      ) : null}
    </dl>
  );
}

export function ShiftReportView({ r }: { r: PosShiftReport }) {
  return (
    <div className="space-y-4" data-testid="shift-report">
      <p className="text-sm text-stone-600">
        {r.terminal} · {r.cashier} · {istTime(r.openedAt)}
        {r.closedAt ? ` to ${istTime(r.closedAt)}` : " (still open)"}
      </p>
      <CashSummary c={r.cash} />
      <SalesTotals r={r} />
    </div>
  );
}
