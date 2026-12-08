"use client";
import type { AttendanceDay, AttendanceStatus } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { markAttendanceSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { StaffTabs } from "@/components/people/staff-tabs";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { istToday } from "@/lib/ops";
import { addDays, ATTENDANCE_LABEL, attendance, dayLabel, hours, weekStart } from "@/lib/people";

const CELL: Record<string, string> = {
  PRESENT: "bg-green-50 text-green-800 border-green-200",
  HALF_DAY: "bg-amber-50 text-amber-800 border-amber-200",
  ABSENT: "bg-red-50 text-red-800 border-red-200",
  LEAVE: "bg-sky-50 text-sky-800 border-sky-200",
  HOLIDAY: "bg-stone-50 text-stone-600 border-stone-200",
};

export default function AttendancePage() {
  const { can } = useAuth();
  const [from, setFrom] = useState(() => weekStart(istToday()));
  const [marking, setMarking] = useState<{ staffId: string; name: string; day: AttendanceDay } | null>(null);
  const to = addDays(from, 6);
  const grid = useQuery({ queryKey: ["attendance", from], queryFn: () => attendance.grid({ from, to }), enabled: can(PERMISSIONS.STAFF_VIEW) });
  if (!can(PERMISSIONS.STAFF_VIEW)) return <NoAccess />;
  const manage = can(PERMISSIONS.ATTENDANCE_MANAGE);
  const today = istToday();
  const days = grid.data?.meta.days ?? [];

  return (
    <>
      <PageHeader title="Staff" sub="Check-ins, late arrivals, leave and hours" />
      <StaffTabs />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-outline" aria-label="Previous week" onClick={() => setFrom(addDays(from, -7))}>
          ←
        </button>
        <span className="min-w-48 text-center text-sm font-medium">
          {dayLabel(from)} – {dayLabel(to)}
        </span>
        <button type="button" className="btn-outline" aria-label="Next week" disabled={addDays(from, 7) > today} onClick={() => setFrom(addDays(from, 7))}>
          →
        </button>
        <p className="ml-auto text-xs text-stone-500">Late means more than 10 minutes after the rostered start. {manage ? "Click a day to correct it." : ""}</p>
      </div>
      <ErrorText error={grid.error} />
      {grid.isPending ? (
        <Skeleton h="h-64" />
      ) : grid.data?.data.length === 0 ? (
        <Empty>No staff in this branch yet.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] table-fixed text-sm">
            <thead>
              <tr>
                <th className="th w-44">Staff</th>
                {days.map((d) => (
                  <th key={d} className={`th text-center ${d === today ? "text-brand-700" : ""}`}>
                    {dayLabel(d, false)}
                  </th>
                ))}
                <th className="th w-28 text-right">Week</th>
              </tr>
            </thead>
            <tbody>
              {(grid.data?.data ?? []).map((r) => (
                <tr key={r.staff.id} className="border-t border-stone-100" data-testid="attendance-row">
                  <td className="td">
                    <span className="font-medium">{r.staff.name}</span>
                    <span className="block text-xs text-stone-500">{r.staff.designation}</span>
                  </td>
                  {r.days.map((c) => {
                    const label = c.status ? ATTENDANCE_LABEL[c.status] : c.shift ? `Shift ${c.shift.start}` : "";
                    const body = (
                      <>
                        <span className="block font-medium">{label || (c.date <= today ? "—" : "")}</span>
                        {c.checkIn ? (
                          <span className="block tabular-nums">
                            {c.checkIn}
                            {c.checkOut ? `–${c.checkOut}` : " →"}
                          </span>
                        ) : null}
                        {c.late ? <span className="block font-semibold text-red-700">Late</span> : null}
                      </>
                    );
                    const cls = `block w-full rounded-md border px-1.5 py-1 text-left text-xs ${c.status ? CELL[c.status] : "border-transparent text-stone-500"}`;
                    return (
                      <td key={c.date} className="td p-1">
                        {manage && c.date <= today ? (
                          <button type="button" className={`${cls} hover:ring-2 hover:ring-brand-200`} aria-label={`${r.staff.name}, ${dayLabel(c.date)}: ${label || "not marked"}`} onClick={() => setMarking({ staffId: r.staff.id, name: r.staff.name ?? "Staff", day: c })} data-testid="attendance-cell">
                            {body}
                          </button>
                        ) : (
                          <div className={cls}>{body}</div>
                        )}
                      </td>
                    );
                  })}
                  <td className="td text-right text-xs">
                    <span className="block font-medium tabular-nums">{r.summary.present} days</span>
                    <span className="block text-stone-500 tabular-nums">{hours(r.summary.workedMinutes)}</span>
                    {r.summary.late ? <span className="block text-red-700">{r.summary.late} late</span> : null}
                    {r.summary.absent ? <span className="block text-red-700">{r.summary.absent} absent</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {marking ? <MarkDay {...marking} onClose={() => setMarking(null)} /> : null}
    </>
  );
}

function MarkDay({ staffId, name, day, onClose }: { staffId: string; name: string; day: AttendanceDay; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ status: (day.status ?? "PRESENT") as AttendanceStatus, checkIn: day.checkIn ?? day.shift?.start ?? "", checkOut: day.checkOut ?? day.shift?.end ?? "", notes: day.notes ?? "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const working = d.status === "PRESENT" || d.status === "HALF_DAY";
  const m = useMutation({
    mutationFn: () => {
      const r = validate(markAttendanceSchema, { staffId, date: day.date, status: d.status, checkIn: working && d.checkIn ? d.checkIn : undefined, checkOut: working && d.checkOut ? d.checkOut : undefined, notes: d.notes || undefined });
      if (!r.ok) throw r.errors;
      return attendance.mark(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["attendance"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open title={`${name} · ${dayLabel(day.date)}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <fieldset>
          <legend className="label">Mark as</legend>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(ATTENDANCE_LABEL) as AttendanceStatus[]).map((s) => (
              <label key={s} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${d.status === s ? "border-brand-500 bg-brand-50 font-medium text-brand-700" : "border-stone-200"}`}>
                <input type="radio" className="sr-only" name="att-status" checked={d.status === s} onChange={() => setD({ ...d, status: s })} />
                {ATTENDANCE_LABEL[s]}
              </label>
            ))}
          </div>
        </fieldset>
        {working ? (
          <div className="grid grid-cols-2 gap-3">
            <Field id="att-in" label="Checked in" type="time" value={d.checkIn} error={errors.checkIn} onChange={(e) => setD({ ...d, checkIn: e.target.value })} />
            <Field id="att-out" label="Checked out" type="time" value={d.checkOut} error={errors.checkOut} onChange={(e) => setD({ ...d, checkOut: e.target.value })} />
          </div>
        ) : null}
        <Field id="att-notes" label="Note (optional)" placeholder="Sick leave, forgot to check out…" value={d.notes} error={errors.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
