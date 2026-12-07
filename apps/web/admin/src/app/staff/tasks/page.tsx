"use client";
import { formatDateTime, type StaffTask, type TaskStatus } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { taskSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { StaffTabs } from "@/components/people/staff-tabs";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { PRIORITY_LABEL, staff, TASK_STATUS_LABEL, tasks } from "@/lib/people";

const PRIORITY_TONE: Record<string, "stone" | "amber" | "red" | "brand"> = { LOW: "stone", NORMAL: "brand", HIGH: "amber", URGENT: "red" };

export default function TasksPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState<"OPEN" | TaskStatus | "">("OPEN");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<StaffTask | "new" | null>(null);
  const list = useQuery({ queryKey: ["tasks", status, page], queryFn: () => tasks.list({ status: status || undefined, page, pageSize: 25 }), enabled: can(PERMISSIONS.TASKS_MANAGE) });
  if (!can(PERMISSIONS.TASKS_MANAGE)) return <NoAccess />;
  return (
    <>
      <PageHeader title="Staff" sub="Jobs to do, who has them and when they're due">
        <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
          New task
        </button>
      </PageHeader>
      <StaffTabs />
      <select className="input mb-4 w-auto" aria-label="Show tasks" value={status} onChange={(e) => (setStatus(e.target.value as typeof status), setPage(1))}>
        <option value="OPEN">Open</option>
        <option value="DONE">Done</option>
        <option value="CANCELLED">Cancelled</option>
        <option value="">All</option>
      </select>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-48" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Task</th>
                <th className="th">Who</th>
                <th className="th">Priority</th>
                <th className="th">Due</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {(list.data?.data ?? []).map((t) => (
                <tr key={t.id} className="border-t border-stone-100" data-testid="task-row">
                  <td className="td">
                    <button type="button" className="text-left font-medium text-brand-700 hover:underline" onClick={() => setEditing(t)}>
                      {t.title}
                    </button>
                    {t.description ? <span className="block max-w-md truncate text-xs text-stone-500">{t.description}</span> : null}
                  </td>
                  <td className="td">{t.assignee?.name ?? <span className="text-stone-400">Anyone</span>}</td>
                  <td className="td">
                    <Pill tone={PRIORITY_TONE[t.priority]}>{PRIORITY_LABEL[t.priority]}</Pill>
                  </td>
                  <td className={`td text-xs ${t.overdue ? "font-semibold text-red-700" : ""}`}>{t.dueAt ? formatDateTime(t.dueAt) : "—"}</td>
                  <td className="td text-xs">
                    {TASK_STATUS_LABEL[t.status]}
                    {t.completedAt ? <span className="block text-stone-500">{formatDateTime(t.completedAt)}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>{status === "OPEN" ? "Nothing open. Add a task to hand out a job." : "No tasks here."}</Empty> : null}
        </div>
      )}
      {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
      {editing ? <TaskForm task={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

/** "2026-12-08T09:30:00.000Z" → "2026-12-08T15:00" for a datetime-local input in IST. */
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? `${v}:00+05:30` : undefined);

function TaskForm({ task, onClose }: { task: StaffTask | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const team = useQuery({ queryKey: ["staff", "", "active", 1, "all"], queryFn: () => staff.list({ status: "active", pageSize: 100 }), enabled: can(PERMISSIONS.STAFF_VIEW) });
  const [d, setD] = useState({ title: task?.title ?? "", description: task?.description ?? "", assigneeId: task?.assignee?.id ?? "", priority: task?.priority ?? "NORMAL", dueAt: toLocal(task?.dueAt ?? null), status: task?.status ?? "TODO" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  const m = useMutation({
    mutationFn: () => {
      const body = { title: d.title, description: d.description || undefined, assigneeId: d.assigneeId || null, priority: d.priority, dueAt: fromLocal(d.dueAt) };
      const r = validate(taskSchema, body);
      if (!r.ok) throw r.errors;
      return task ? tasks.update(task.id, { ...r.data, description: d.description, dueAt: fromLocal(d.dueAt) ?? null, status: d.status } as Parameters<typeof tasks.update>[1]) : tasks.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open title={task ? "Edit task" : "New task"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <Field id="tk-title" label="What needs doing" value={d.title} error={errors.title} onChange={(e) => set({ title: e.target.value })} />
        <div>
          <label className="label" htmlFor="tk-desc">
            Details (optional)
          </label>
          <textarea id="tk-desc" className="input min-h-20" value={d.description} onChange={(e) => set({ description: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="tk-who">
              Assign to
            </label>
            <select id="tk-who" className="input" value={d.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
              <option value="">Anyone</option>
              {(team.data?.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName ?? s.employeeCode} · {s.designation}
                </option>
              ))}
            </select>
            {errors.assigneeId ? <p className="mt-1 text-xs text-red-600">{errors.assigneeId}</p> : null}
          </div>
          <div>
            <label className="label" htmlFor="tk-priority">
              Priority
            </label>
            <select id="tk-priority" className="input" value={d.priority} onChange={(e) => set({ priority: e.target.value as typeof d.priority })}>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <Field id="tk-due" label="Due (optional)" type="datetime-local" value={d.dueAt} error={errors.dueAt} onChange={(e) => set({ dueAt: e.target.value })} />
          {task ? (
            <div>
              <label className="label" htmlFor="tk-status">
                Status
              </label>
              <select id="tk-status" className="input" value={d.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
                {Object.entries(TASK_STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        <p className="text-xs text-stone-500">The person you assign gets a notification and sees it on their My day page.</p>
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
