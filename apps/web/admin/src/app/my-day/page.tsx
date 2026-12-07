"use client";
import { formatDateTime, type MyDay } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useAuth } from "@/components/auth";
import { ChangePassword } from "@/components/people/change-password";
import { Empty, ErrorText, PageHeader, Pill, Skeleton } from "@/components/ui";
import { ATTENDANCE_LABEL, dayLabel, hours, myDay, PRIORITY_LABEL } from "@/lib/people";

export default function MyDayPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-day"], queryFn: () => myDay.get(), refetchInterval: 60_000 });
  const put = (d: MyDay) => qc.setQueryData(["my-day"], d);
  const checkIn = useMutation({ mutationFn: () => myDay.checkIn(), onSuccess: put });
  const checkOut = useMutation({ mutationFn: () => myDay.checkOut(), onSuccess: put });
  const task = useMutation({ mutationFn: (v: { id: string; status: "TODO" | "IN_PROGRESS" | "DONE" }) => myDay.setTaskStatus(v.id, v.status), onSuccess: put });
  const d = q.data;
  const first = user?.fullName?.split(" ")[0];

  if (q.error && (q.error as { code?: string }).code === "NO_STAFF_PROFILE")
    return (
      <>
        <PageHeader title="My day" />
        <Empty>Your account has no staff profile, so there's no roster or attendance for you. Ask the owner to add you under Staff.</Empty>
        <div className="mt-8 border-t border-stone-200 pt-4">
          <ChangePassword />
        </div>
      </>
    );

  return (
    <>
      <PageHeader title={first ? `Hello, ${first}` : "My day"} sub={d ? dayLabel(d.today) : undefined} />
      <ErrorText error={q.error ?? checkIn.error ?? checkOut.error ?? task.error} />
      {!d ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div className="space-y-4">
            <section className="card p-5" aria-labelledby="att-h">
              <h2 id="att-h" className="text-sm font-semibold text-stone-500">
                Attendance
              </h2>
              {d.attendance?.checkIn ? (
                <p className="mt-1 text-2xl font-semibold" data-testid="attendance-state">
                  {d.attendance.checkOut ? `Done for the day` : `Checked in at ${d.attendance.checkIn}`}
                </p>
              ) : (
                <p className="mt-1 text-2xl font-semibold" data-testid="attendance-state">
                  Not checked in
                </p>
              )}
              {d.attendance?.checkOut ? (
                <p className="text-sm text-stone-600">
                  {d.attendance.checkIn}–{d.attendance.checkOut} · {hours(d.attendance.workedMinutes)} · {ATTENDANCE_LABEL[d.attendance.status]}
                </p>
              ) : null}
              <div className="mt-4 flex gap-2">
                {d.canCheckIn ? (
                  <button type="button" className="btn-primary px-6 py-3 text-base" disabled={checkIn.isPending} onClick={() => checkIn.mutate()}>
                    Check in
                  </button>
                ) : null}
                {d.canCheckOut ? (
                  <button type="button" className="btn-outline px-6 py-3 text-base" disabled={checkOut.isPending} onClick={() => checkOut.mutate()}>
                    Check out
                  </button>
                ) : null}
              </div>
            </section>

            <section className="card p-5" aria-labelledby="shifts-h">
              <h2 id="shifts-h" className="mb-2 text-sm font-semibold text-stone-500">
                My shifts this week
              </h2>
              {d.shifts.length ? (
                <ul className="divide-y divide-stone-100 text-sm">
                  {d.shifts.map((s) => (
                    <li key={s.id} className="flex items-center justify-between py-2">
                      <span>
                        <span className="font-medium">{s.date === d.today ? "Today" : dayLabel(s.date)}</span>
                        {s.name ? <span className="text-stone-500"> · {s.name}</span> : null}
                      </span>
                      <span className="tabular-nums">
                        {s.startTime}–{s.endTime}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-stone-500">No shifts rostered for the next 7 days.</p>
              )}
            </section>

            {d.work.productionToday !== null || d.work.kitchenOpen !== null || d.work.tillOpen !== null ? (
              <section className="card grid grid-cols-3 gap-2 p-5 text-center" aria-label="Work waiting">
                {d.work.productionToday !== null ? (
                  <Link href="/production" className="rounded-lg p-2 hover:bg-stone-50">
                    <span className="block text-2xl font-semibold tabular-nums">{d.work.productionToday}</span>
                    <span className="text-xs text-stone-500">batches to make today</span>
                  </Link>
                ) : null}
                {d.work.kitchenOpen !== null ? (
                  <Link href="/kitchen" className="rounded-lg p-2 hover:bg-stone-50">
                    <span className="block text-2xl font-semibold tabular-nums">{d.work.kitchenOpen}</span>
                    <span className="text-xs text-stone-500">kitchen tickets open</span>
                  </Link>
                ) : null}
                {d.work.tillOpen !== null ? (
                  <Link href="/pos" className="rounded-lg p-2 hover:bg-stone-50">
                    <span className="block text-base font-semibold">{d.work.tillOpen ?? "—"}</span>
                    <span className="text-xs text-stone-500">{d.work.tillOpen ? "your till is open" : "no till open"}</span>
                  </Link>
                ) : null}
              </section>
            ) : null}
          </div>

          <section className="card p-5" aria-labelledby="tasks-h">
            <h2 id="tasks-h" className="mb-2 text-sm font-semibold text-stone-500">
              My tasks
            </h2>
            {d.tasks.length ? (
              <ul className="divide-y divide-stone-100">
                {d.tasks.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 py-3" data-testid="my-task">
                    <input type="checkbox" className="mt-1 size-5" aria-label={`Mark "${t.title}" done`} checked={t.status === "DONE"} disabled={task.isPending} onChange={(e) => task.mutate({ id: t.id, status: e.target.checked ? "DONE" : "TODO" })} />
                    <div className="min-w-0 flex-1">
                      <p className={`font-medium ${t.status === "DONE" ? "text-stone-500 line-through" : ""}`}>{t.title}</p>
                      {t.description ? <p className="text-sm text-stone-600">{t.description}</p> : null}
                      <p className="mt-0.5 text-xs text-stone-500">
                        {t.priority !== "NORMAL" ? <Pill tone={t.priority === "URGENT" ? "red" : t.priority === "HIGH" ? "amber" : "stone"}>{PRIORITY_LABEL[t.priority]}</Pill> : null} {t.dueAt ? <span className={t.overdue ? "font-semibold text-red-700" : ""}>Due {formatDateTime(t.dueAt)}</span> : null} {t.createdBy ? `· from ${t.createdBy}` : null}
                      </p>
                    </div>
                    {t.status === "TODO" ? (
                      <button type="button" className="btn-ghost text-xs" disabled={task.isPending} onClick={() => task.mutate({ id: t.id, status: "IN_PROGRESS" })}>
                        Start
                      </button>
                    ) : t.status === "IN_PROGRESS" ? (
                      <Pill tone="amber">In progress</Pill>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-stone-500">Nothing assigned to you right now.</p>
            )}
          </section>
        </div>
      )}
      <div className="mt-8 border-t border-stone-200 pt-4">
        <ChangePassword />
      </div>
    </>
  );
}
