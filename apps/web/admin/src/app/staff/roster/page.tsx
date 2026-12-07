"use client";
import type { Shift } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { createShiftsSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { StaffTabs } from "@/components/people/staff-tabs";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { istToday } from "@/lib/ops";
import { addDays, dayLabel, roster, staff, weekStart } from "@/lib/people";

const TONE: Record<string, "stone" | "green" | "red" | "amber" | "brand"> = { SCHEDULED: "brand", STARTED: "amber", COMPLETED: "green", MISSED: "red", CANCELLED: "stone" };
const STATUS: Record<string, string> = { SCHEDULED: "", STARTED: "On shift", COMPLETED: "Done", MISSED: "Missed", CANCELLED: "Cancelled" };

export default function RosterPage() {
  const { can } = useAuth();
  const [from, setFrom] = useState(() => weekStart(istToday()));
  const [adding, setAdding] = useState<{ staffId?: string; date?: string } | null>(null);
  const [open, setOpen] = useState<Shift | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const team = useQuery({ queryKey: ["staff", "", "active", 1, "all"], queryFn: () => staff.list({ status: "active", pageSize: 100 }), enabled: can(PERMISSIONS.STAFF_VIEW) });
  const shifts = useQuery({ queryKey: ["shifts", from], queryFn: () => roster.list({ from, to: addDays(from, 6) }), enabled: can(PERMISSIONS.STAFF_VIEW) });
  if (!can(PERMISSIONS.STAFF_VIEW)) return <NoAccess />;
  const manage = can(PERMISSIONS.SHIFTS_MANAGE);
  const today = istToday();
  const people = team.data?.data ?? [];

  return (
    <>
      <PageHeader title="Staff" sub="Who works when">
        {manage ? (
          <button type="button" className="btn-primary" onClick={() => setAdding({})}>
            Add shifts
          </button>
        ) : null}
      </PageHeader>
      <StaffTabs />
      <div className="mb-3 flex items-center gap-2">
        <button type="button" className="btn-outline" aria-label="Previous week" onClick={() => setFrom(addDays(from, -7))}>
          ←
        </button>
        <span className="min-w-48 text-center text-sm font-medium" data-testid="roster-week">
          {dayLabel(from)} – {dayLabel(addDays(from, 6))}
        </span>
        <button type="button" className="btn-outline" aria-label="Next week" onClick={() => setFrom(addDays(from, 7))}>
          →
        </button>
        {from !== weekStart(today) ? (
          <button type="button" className="btn-ghost" onClick={() => setFrom(weekStart(today))}>
            This week
          </button>
        ) : null}
      </div>
      <ErrorText error={team.error ?? shifts.error} />
      {team.isPending || shifts.isPending ? (
        <Skeleton h="h-64" />
      ) : people.length === 0 ? (
        <Empty>Add staff first, then roster their shifts here.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] table-fixed text-sm">
            <thead>
              <tr>
                <th className="th w-44">Staff</th>
                {days.map((d) => (
                  <th key={d} className={`th text-center ${d === today ? "text-brand-700" : ""}`}>
                    {dayLabel(d, false)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} className="border-t border-stone-100 align-top">
                  <td className="td">
                    <span className="font-medium">{p.fullName ?? p.employeeCode}</span>
                    <span className="block text-xs text-stone-500">{p.designation}</span>
                  </td>
                  {days.map((d) => {
                    const mine = (shifts.data ?? []).filter((s) => s.staff.id === p.id && s.date === d);
                    return (
                      <td key={d} className={`td p-1 ${d === today ? "bg-brand-50/40" : ""}`}>
                        <div className="space-y-1">
                          {mine.map((s) => (
                            <button key={s.id} type="button" onClick={() => setOpen(s)} className={`block w-full rounded-md border px-1.5 py-1 text-left text-xs ${s.status === "CANCELLED" ? "border-stone-200 text-stone-500 line-through" : "border-brand-200 bg-white hover:border-brand-400"}`} data-testid="shift">
                              <span className="font-medium tabular-nums">
                                {s.startTime}–{s.endTime}
                              </span>
                              {s.name ? <span className="block truncate text-stone-500">{s.name}</span> : null}
                              {STATUS[s.status] ? <Pill tone={TONE[s.status]}>{STATUS[s.status]}</Pill> : null}
                            </button>
                          ))}
                          {manage && d >= today ? (
                            <button type="button" className="block w-full rounded-md px-1 py-0.5 text-xs text-stone-500 hover:bg-stone-100 hover:text-stone-700" aria-label={`Add a shift for ${p.fullName ?? p.employeeCode} on ${dayLabel(d)}`} onClick={() => setAdding({ staffId: p.id, date: d })}>
                              +
                            </button>
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding ? <AddShifts people={people.map((p) => ({ id: p.id, name: p.fullName ?? p.employeeCode }))} weekFrom={from} initial={adding} onClose={() => setAdding(null)} /> : null}
      {open ? <ShiftDetail shift={open} manage={manage} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function AddShifts({ people, weekFrom, initial, onClose }: { people: Array<{ id: string; name: string }>; weekFrom: string; initial: { staffId?: string; date?: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const today = istToday();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekFrom, i));
  const [d, setD] = useState({ staffIds: initial.staffId ? [initial.staffId] : ([] as string[]), dates: initial.date ? [initial.date] : ([] as string[]), name: "", startTime: "07:00", endTime: "15:00", notes: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const m = useMutation({
    mutationFn: () => {
      const r = validate(createShiftsSchema, { ...d, name: d.name || undefined, notes: d.notes || undefined });
      if (!r.ok) throw r.errors;
      return roster.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["shifts"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open wide title="Add shifts" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <fieldset>
          <legend className="label">Who</legend>
          <div className="grid max-h-40 gap-1 overflow-y-auto sm:grid-cols-3">
            {people.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={d.staffIds.includes(p.id)} onChange={() => set({ staffIds: flip(d.staffIds, p.id) })} />
                {p.name}
              </label>
            ))}
          </div>
          {errors.staffIds ? <p className="mt-1 text-xs text-red-600">Choose at least one person</p> : null}
        </fieldset>
        <fieldset>
          <legend className="label">Which days</legend>
          <div className="flex flex-wrap gap-1.5">
            {days.map((day) => (
              <label key={day} className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-sm ${day < today ? "opacity-40" : ""}`}>
                <input type="checkbox" disabled={day < today} checked={d.dates.includes(day)} onChange={() => set({ dates: flip(d.dates, day) })} />
                {dayLabel(day)}
              </label>
            ))}
          </div>
          {errors.dates ? <p className="mt-1 text-xs text-red-600">Choose at least one day</p> : null}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="sh-start" label="Starts" type="time" value={d.startTime} error={errors.startTime} onChange={(e) => set({ startTime: e.target.value })} />
          <Field id="sh-end" label="Ends" type="time" value={d.endTime} error={errors.endTime} onChange={(e) => set({ endTime: e.target.value })} hint={d.endTime < d.startTime ? "Ends the next morning" : undefined} />
          <Field id="sh-name" label="Shift name (optional)" placeholder="Morning bake" value={d.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <Field id="sh-notes" label="Notes (optional)" value={d.notes} error={errors.notes} onChange={(e) => set({ notes: e.target.value })} />
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-sm text-stone-500">{d.staffIds.length * d.dates.length} shift{d.staffIds.length * d.dates.length === 1 ? "" : "s"}</span>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Add
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ShiftDetail({ shift, manage, onClose }: { shift: Shift; manage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [err, setErr] = useState<unknown>(null);
  const [times, setTimes] = useState({ startTime: shift.startTime, endTime: shift.endTime });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["shifts"] });
    onClose();
  };
  const update = useMutation({ mutationFn: (body: Parameters<typeof roster.update>[1]) => roster.update(shift.id, body), onSuccess: done, onError: setErr });
  const remove = useMutation({ mutationFn: () => roster.remove(shift.id), onSuccess: done, onError: setErr });
  const editable = manage && shift.status === "SCHEDULED";
  return (
    <Modal open title={`${shift.staff.name ?? "Shift"} · ${dayLabel(shift.date)}`} onClose={onClose}>
      <ErrorText error={err} />
      <dl className="mb-4 grid grid-cols-2 gap-2 text-sm">
        <dt className="text-stone-500">Time</dt>
        <dd className="tabular-nums">
          {shift.startTime}–{shift.endTime}
        </dd>
        {shift.name ? (
          <>
            <dt className="text-stone-500">Shift</dt>
            <dd>{shift.name}</dd>
          </>
        ) : null}
        <dt className="text-stone-500">Status</dt>
        <dd>{STATUS[shift.status] || "Scheduled"}</dd>
        {shift.notes ? (
          <>
            <dt className="text-stone-500">Notes</dt>
            <dd>{shift.notes}</dd>
          </>
        ) : null}
      </dl>
      {editable ? (
        <div className="space-y-3">
          <div className="flex items-end gap-2">
            <Field id="sd-start" label="Starts" type="time" value={times.startTime} onChange={(e) => setTimes({ ...times, startTime: e.target.value })} />
            <Field id="sd-end" label="Ends" type="time" value={times.endTime} onChange={(e) => setTimes({ ...times, endTime: e.target.value })} />
            <button type="button" className="btn-outline" disabled={update.isPending} onClick={() => update.mutate(times)}>
              Change time
            </button>
          </div>
          <div className="flex justify-end gap-2 border-t border-stone-200 pt-3">
            <button type="button" className="btn-outline" disabled={update.isPending} onClick={() => update.mutate({ status: "CANCELLED" })}>
              Cancel shift
            </button>
            <button type="button" className="btn-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
              Delete
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
