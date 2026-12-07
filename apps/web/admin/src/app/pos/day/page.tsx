"use client";
import { formatINR } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { istTime, SalesTotals } from "@/components/pos/report";
import { NoAccess } from "@/components/shell";
import { ErrorText, Pill, Skeleton } from "@/components/ui";
import { pos } from "@/lib/pos";

const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

/** End-of-day: every shift's cash count and the branch's counter totals, ready to print and file. */
export default function DayClosePage() {
  const { can } = useAuth();
  const [date, setDate] = useState(todayIst);
  const allowed = can(PERMISSIONS.REPORTS_VIEW);
  const r = useQuery({
    queryKey: ["pos-day", date],
    queryFn: () => pos.dayReport(date),
    enabled: allowed,
  });
  if (!allowed)
    return (
      <div className="p-6">
        <NoAccess />
      </div>
    );
  return (
    <div className="mx-auto h-full max-w-5xl overflow-y-auto p-4">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <h1 className="mr-auto text-2xl font-bold text-choco-700">Day close</h1>
        <label className="text-sm print:hidden">
          <span className="label">Day</span>
          <input
            type="date"
            className="input"
            value={date}
            max={todayIst()}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn-outline print:hidden"
          onClick={() => window.print()}
        >
          Print
        </button>
      </div>
      <ErrorText error={r.error} />
      {!r.data ? (
        r.isPending ? (
          <Skeleton h="h-96" />
        ) : null
      ) : (
        <div className="space-y-4">
          {r.data.openShifts ? (
            <p
              role="alert"
              className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
            >
              {r.data.openShifts} shift
              {r.data.openShifts === 1 ? " is" : "s are"} still open. Figures
              will change until{" "}
              {r.data.openShifts === 1 ? "it closes" : "they close"}.
            </p>
          ) : null}
          <section className="card p-4">
            <h2 className="mb-3 font-semibold">Counter sales</h2>
            <SalesTotals r={r.data} />
          </section>
          <section className="card overflow-x-auto">
            <h2 className="px-4 pt-4 font-semibold">Shifts and cash</h2>
            {r.data.shifts.length ? (
              <table className="w-full" data-testid="day-shifts">
                <thead>
                  <tr>
                    <th className="th">Till</th>
                    <th className="th">Cashier</th>
                    <th className="th">Time</th>
                    <th className="th text-right">Opening</th>
                    <th className="th text-right">Expected</th>
                    <th className="th text-right">Counted</th>
                    <th className="th text-right">Difference</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {r.data.shifts.map((s) => {
                    const v = s.variance === null ? null : Number(s.variance);
                    return (
                      <tr key={s.id}>
                        <td className="td">{s.terminal}</td>
                        <td className="td">{s.cashier}</td>
                        <td className="td text-stone-600">
                          {istTime(s.openedAt)}
                          {s.closedAt ? ` to ${istTime(s.closedAt)}` : ""}{" "}
                          {s.status === "OPEN" ? (
                            <Pill tone="green">Open</Pill>
                          ) : null}
                        </td>
                        <td className="td text-right tabular-nums">
                          {formatINR(s.openingCash) || "₹0"}
                        </td>
                        <td className="td text-right tabular-nums">
                          {s.expectedCash
                            ? formatINR(s.expectedCash) || "₹0"
                            : "—"}
                        </td>
                        <td className="td text-right tabular-nums">
                          {s.countedCash
                            ? formatINR(s.countedCash) || "₹0"
                            : "—"}
                        </td>
                        <td
                          className={`td text-right tabular-nums ${v ? (v < 0 ? "text-red-700" : "text-amber-800") : ""}`}
                        >
                          {v === null
                            ? "—"
                            : v === 0
                              ? "Matches"
                              : `${v < 0 ? "Short" : "Over"} ${formatINR(Math.abs(v))}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="p-4 text-sm text-stone-500">
                No shifts on this day.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
