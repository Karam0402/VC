"use client";
import type { Role } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { ErrorText, Modal, PageHeader, Pill, Skeleton } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, type FieldErrors } from "@/lib/form";

const MODULE_LABEL: Record<string, string> = {
  dashboard: "Overview",
  orders: "Orders",
  products: "Products",
  categories: "Categories",
  customers: "Customers",
  coupons: "Coupons",
  settings: "Settings",
  roles: "Roles",
  pos: "Counter (POS)",
  kitchen: "Kitchen",
  inventory: "Inventory",
  reports: "Reports",
  staff: "Staff",
};

function title(code: string) {
  return code
    .split(".")
    .slice(1)
    .join(" ")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

export default function RolesPage() {
  const { can, reload } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.ROLES_MANAGE);
  const roles = useQuery({ queryKey: ["admin-roles"], queryFn: admin.roles.list, enabled: allowed });
  const perms = useQuery({ queryKey: ["admin-permissions"], queryFn: admin.roles.permissions, enabled: allowed });
  const [selected, setSelected] = useState<string | null>(null);
  const role = roles.data?.find((r) => r.id === selected) ?? roles.data?.find((r) => r.code !== "CUSTOMER") ?? null;
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState(false);
  useEffect(() => setSaved(false), [role?.id]);
  useEffect(() => setChecked(new Set(role?.permissions ?? [])), [role?.id, role?.permissions]);

  const groups = useMemo(() => {
    const m = new Map<string, Array<{ code: string; description: string | null }>>();
    for (const p of perms.data ?? []) m.set(p.module, [...(m.get(p.module) ?? []), p]);
    return [...m.entries()];
  }, [perms.data]);

  const save = useMutation({
    mutationFn: () => admin.roles.setPermissions(role!.id, [...checked]),
    onSuccess: async () => {
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ["admin-roles"] });
      await reload();
    },
  });

  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ name: "", code: "", description: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const create = useMutation({
    mutationFn: () => admin.roles.create({ name: draft.name.trim(), code: draft.code.trim().toUpperCase(), description: draft.description.trim() || undefined, permissions: [] }),
    onSuccess: async (r: Role) => {
      setCreating(false);
      setDraft({ name: "", code: "", description: "" });
      await qc.invalidateQueries({ queryKey: ["admin-roles"] });
      setSelected(r.id);
    },
    onError: (e) => setErrors(apiErrors(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => admin.roles.remove(id),
    onSuccess: async () => {
      setSelected(null);
      await qc.invalidateQueries({ queryKey: ["admin-roles"] });
    },
  });

  if (!allowed) return <NoAccess />;
  const locked = role?.code === "OWNER";
  const dirty = role ? checked.size !== role.permissions.length || role.permissions.some((p) => !checked.has(p)) : false;

  return (
    <>
      <PageHeader title="Roles & permissions" sub="What each kind of staff member can see and do. Changes apply the next time they load a page.">
        <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
          New role
        </button>
      </PageHeader>
      <ErrorText error={roles.error ?? perms.error} />
      {roles.isPending || perms.isPending ? (
        <Skeleton h="h-96" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-4">
          <nav className="card h-fit p-2" aria-label="Roles">
            <ul>
              {roles.data
                ?.filter((r) => r.code !== "CUSTOMER")
                .map((r) => (
                  <li key={r.id}>
                    <button type="button" aria-current={r.id === role?.id} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${r.id === role?.id ? "bg-brand-50 font-semibold text-brand-700" : "hover:bg-stone-50"}`} onClick={() => setSelected(r.id)}>
                      {r.name}
                      <span className="block text-xs font-normal text-stone-500">
                        {r.userCount} staff · {r.permissions.length} permissions
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </nav>
          {role ? (
            <section className="card p-5 lg:col-span-3">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">
                    {role.name} {role.isSystem ? <Pill>Built in</Pill> : null}
                  </h2>
                  {role.description ? <p className="text-sm text-stone-600">{role.description}</p> : null}
                  {locked ? <p className="mt-1 text-sm text-stone-600">The Owner role always has every permission.</p> : null}
                </div>
                {!role.isSystem ? (
                  <button type="button" className="btn-ghost text-red-700" onClick={() => remove.mutate(role.id)} disabled={remove.isPending}>
                    Delete role
                  </button>
                ) : null}
              </div>
              <ErrorText error={remove.error} />
              <fieldset disabled={locked} className="grid gap-4 md:grid-cols-2">
                {groups.map(([module, list]) => (
                  <div key={module} role="group" aria-label={MODULE_LABEL[module] ?? module} className="rounded-lg border border-stone-200 p-3">
                    <h3 className="mb-2 text-sm font-semibold">{MODULE_LABEL[module] ?? module.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())}</h3>
                    <ul className="space-y-1.5">
                      {list.map((p) => (
                        <li key={p.code}>
                          <label className="flex items-start gap-2 text-sm">
                            <input
                              type="checkbox"
                              className="mt-0.5 size-4 accent-brand-600"
                              checked={locked || checked.has(p.code)}
                              onChange={(e) => {
                                const next = new Set(checked);
                                if (e.target.checked) next.add(p.code);
                                else next.delete(p.code);
                                setChecked(next);
                                setSaved(false);
                              }}
                            />
                            <span>
                              {title(p.code)}
                              {p.description ? <span className="block text-xs text-stone-500">{p.description}</span> : null}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </fieldset>
              <ErrorText error={save.error} />
              {!locked ? (
                <div className="mt-4 flex items-center gap-3">
                  <button type="button" className="btn-primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                    {save.isPending ? "Saving…" : "Save permissions"}
                  </button>
                  {saved && !dirty ? <span role="status" className="text-sm text-green-800">Saved</span> : null}
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
      <Modal open={creating} title="New role" onClose={() => setCreating(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setErrors({});
            create.mutate();
          }}
        >
          <Field id="rl-name" label="Name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} error={errors.name} placeholder="Delivery staff" />
          <Field id="rl-code" label="Code" required value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_") })} error={errors.code} placeholder="DELIVERY_STAFF" hint="Capital letters and underscores." />
          <Field id="rl-desc" label="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} error={errors.description} />
          <FormError message={errors._} />
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            Create role
          </button>
        </form>
      </Modal>
    </>
  );
}
