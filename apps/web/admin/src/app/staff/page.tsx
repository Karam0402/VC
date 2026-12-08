"use client";
import { formatDateTime, formatINR, formatPhone, type StaffMember } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { createStaffSchema, updateStaffSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { StaffTabs } from "@/components/people/staff-tabs";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Pill, Skeleton } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { inventory } from "@/lib/ops";
import { staff } from "@/lib/people";

export default function StaffPage() {
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "all">("active");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<StaffMember | "new" | null>(null);
  useEffect(() => {
    const t = setTimeout(() => (setQ(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);
  const list = useQuery({ queryKey: ["staff", q, status, page], queryFn: () => staff.list({ q: q || undefined, status, page, pageSize: 25 }), enabled: can(PERMISSIONS.STAFF_VIEW) });
  if (!can(PERMISSIONS.STAFF_VIEW)) return can(PERMISSIONS.TASKS_MANAGE) ? <TasksOnly /> : <NoAccess />;
  const manage = can(PERMISSIONS.STAFF_MANAGE);
  return (
    <>
      <PageHeader title="Staff" sub="Your team, their roles and sign-in accounts">
        {manage ? (
          <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
            Add staff member
          </button>
        ) : null}
      </PageHeader>
      <StaffTabs />
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" type="search" placeholder="Name, phone, code or role" aria-label="Search staff" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-auto" aria-label="Show" value={status} onChange={(e) => (setStatus(e.target.value as typeof status), setPage(1))}>
          <option value="active">Active</option>
          <option value="inactive">Deactivated</option>
          <option value="all">Everyone</option>
        </select>
      </div>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Name</th>
                <th className="th">Job</th>
                <th className="th">Roles</th>
                <th className="th">Sign-in</th>
                <th className="th">Branch</th>
                {manage ? <th className="th text-right">Monthly pay</th> : null}
              </tr>
            </thead>
            <tbody>
              {(list.data?.data ?? []).map((s) => (
                <tr key={s.id} className="border-t border-stone-100" data-testid="staff-row">
                  <td className="td">
                    {manage ? (
                      <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setEditing(s)}>
                        {s.fullName ?? s.employeeCode}
                      </button>
                    ) : (
                      <span className="font-medium">{s.fullName ?? s.employeeCode}</span>
                    )}{" "}
                    {s.active ? null : <Pill tone="red">Deactivated</Pill>}
                    <span className="block font-mono text-xs text-stone-500">{s.employeeCode}</span>
                  </td>
                  <td className="td">{s.designation}</td>
                  <td className="td text-xs">{s.roles.map((r) => (r.branch ? `${r.name} (${r.branch.name})` : r.name)).join(", ") || "—"}</td>
                  <td className="td text-xs">
                    {s.email ?? (s.phone ? formatPhone(s.phone) : "—")}
                    <span className="block text-stone-500">{s.lastLoginAt ? `Last in ${formatDateTime(s.lastLoginAt)}` : "Never signed in"}</span>
                  </td>
                  <td className="td text-xs">{s.branch.name}</td>
                  {manage ? <td className="td text-right tabular-nums">{s.monthlySalary ? formatINR(s.monthlySalary) : "—"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>{q ? "No one matches that search." : status === "inactive" ? "No deactivated staff." : "No staff yet. Add your first team member."}</Empty> : null}
        </div>
      )}
      {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
      {editing ? <StaffForm member={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

/** People who hand out tasks but can't see the team list land on the Tasks tab. */
function TasksOnly() {
  useEffect(() => {
    window.location.replace("/staff/tasks");
  }, []);
  return null;
}

function StaffForm({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => admin.roles.list() });
  const branches = useQuery({ queryKey: ["stock-branches"], queryFn: () => inventory.branches() });
  const [d, setD] = useState({
    fullName: member?.fullName ?? "",
    email: member?.email ?? "",
    phone: member?.phone?.replace(/^\+91/, "") ?? "",
    password: "",
    branchId: member?.branch.id ?? "",
    designation: member?.designation ?? "",
    joiningDate: member?.joiningDate ?? "",
    monthlySalary: member?.monthlySalary ?? "",
    emergencyContact: member?.emergencyContact ?? "",
    roleIds: member?.roles.map((r) => r.roleId) ?? ([] as string[]),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [newPassword, setNewPassword] = useState("");
  const [notice, setNotice] = useState("");
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  const branchId = d.branchId || branches.data?.find((b) => b.current)?.id || branches.data?.[0]?.id || "";
  const done = () => {
    void qc.invalidateQueries({ queryKey: ["staff"] });
    onClose();
  };

  const save = useMutation({
    mutationFn: async () => {
      const job = { fullName: d.fullName, designation: d.designation, branchId, joiningDate: d.joiningDate || undefined, monthlySalary: d.monthlySalary || undefined, emergencyContact: d.emergencyContact || undefined };
      if (!member) {
        const r = validate(createStaffSchema, { ...job, email: d.email || undefined, phone: d.phone || undefined, password: d.password, roles: d.roleIds.map((roleId) => ({ roleId, branchId: null })) });
        if (!r.ok) throw r.errors;
        return staff.create(r.data);
      }
      const r = validate(updateStaffSchema, { ...job, email: d.email || null, phone: d.phone || null, joiningDate: d.joiningDate || null, monthlySalary: d.monthlySalary || null, emergencyContact: d.emergencyContact || null });
      if (!r.ok) throw r.errors;
      if (!d.roleIds.length) throw { roles: "Give at least one role" } satisfies FieldErrors;
      const updated = await staff.update(member.id, r.data);
      const before = member.roles.map((x) => x.roleId).sort().join();
      if (before !== [...d.roleIds].sort().join()) await staff.setRoles(member.userId, d.roleIds.map((roleId) => ({ roleId, branchId: member.roles.find((x) => x.roleId === roleId)?.branch?.id ?? null })));
      return updated;
    },
    onSuccess: done,
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const toggle = useMutation({
    mutationFn: () => (member!.active ? staff.deactivate(member!.id) : staff.reactivate(member!.id)),
    onSuccess: done,
    onError: (e) => setErrors(apiErrors(e)),
  });
  const reset = useMutation({
    mutationFn: () => staff.setPassword(member!.id, newPassword),
    onSuccess: () => (setNewPassword(""), setNotice("Password changed. They have been signed out everywhere.")),
    onError: (e) => setErrors(apiErrors(e)),
  });
  const self = member?.userId === user?.id;

  return (
    <Modal open wide title={member ? `${member.fullName ?? member.employeeCode}` : "Add staff member"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          save.mutate();
        }}
      >
        <FormError message={errors._} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="st-name" label="Full name" value={d.fullName} error={errors.fullName} onChange={(e) => set({ fullName: e.target.value })} />
          <Field id="st-job" label="Job title" placeholder="Baker, Cashier, Delivery…" value={d.designation} error={errors.designation} onChange={(e) => set({ designation: e.target.value })} />
          <Field id="st-email" label="Email" type="email" value={d.email} error={errors.email} onChange={(e) => set({ email: e.target.value })} hint="Email or mobile is used to sign in" />
          <Field id="st-phone" label="Mobile" inputMode="tel" value={d.phone} error={errors.phone} onChange={(e) => set({ phone: e.target.value })} />
          {member ? null : <Field id="st-pass" label="First password" type="password" autoComplete="new-password" value={d.password} error={errors.password} onChange={(e) => set({ password: e.target.value })} hint="Share it in person; they can change it after signing in" />}
          <div>
            <label className="label" htmlFor="st-branch">
              Home branch
            </label>
            <select id="st-branch" className="input" value={branchId} onChange={(e) => set({ branchId: e.target.value })}>
              {(branches.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <Field id="st-joined" label="Joined on" type="date" value={d.joiningDate} error={errors.joiningDate} onChange={(e) => set({ joiningDate: e.target.value })} />
          <Field id="st-pay" label="Monthly pay (₹)" inputMode="decimal" value={d.monthlySalary} error={errors.monthlySalary} onChange={(e) => set({ monthlySalary: e.target.value })} />
          <Field id="st-emergency" label="Emergency contact" placeholder="Name and phone" value={d.emergencyContact} error={errors.emergencyContact} onChange={(e) => set({ emergencyContact: e.target.value })} />
        </div>
        <fieldset>
          <legend className="label">Roles</legend>
          <p className="mb-2 text-xs text-stone-500">Roles decide what they can see and do. Edit what each role allows under Roles &amp; permissions.</p>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {(roles.data ?? [])
              .filter((r) => r.code !== "CUSTOMER")
              .map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={d.roleIds.includes(r.id)} onChange={(e) => set({ roleIds: e.target.checked ? [...d.roleIds, r.id] : d.roleIds.filter((x) => x !== r.id) })} />
                  {r.name}
                </label>
              ))}
          </div>
          {errors.roles ? <p className="mt-1 text-xs text-red-600">{errors.roles}</p> : null}
        </fieldset>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>
            {member ? "Save changes" : "Create account"}
          </button>
        </div>
      </form>
      {member ? (
        <div className="mt-6 space-y-4 border-t border-stone-200 pt-4">
          {notice ? <p className="text-sm text-green-700">{notice}</p> : null}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setErrors({});
              reset.mutate();
            }}
          >
            <Field id="st-newpass" label="Set a new password" type="password" autoComplete="new-password" value={newPassword} error={errors.password} onChange={(e) => setNewPassword(e.target.value)} />
            <button type="submit" className="btn-outline" disabled={!newPassword || reset.isPending}>
              Change password
            </button>
          </form>
          {self ? null : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-stone-600">{member.active ? "Deactivating signs them out everywhere and stops them signing in. Their history stays." : "They can sign in again once reactivated."}</p>
              <button type="button" className={member.active ? "btn-danger" : "btn-outline"} disabled={toggle.isPending} onClick={() => toggle.mutate()}>
                {member.active ? "Deactivate" : "Reactivate"}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
