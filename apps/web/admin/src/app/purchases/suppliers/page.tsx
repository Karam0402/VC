"use client";
import { formatDay, formatINR, formatPhone, type Supplier } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { supplierSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { PayForm } from "@/components/ops/pay-supplier";
import { PurchasingTabs } from "@/components/ops/purchasing-tabs";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton, Toggle } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { purchases } from "@/lib/ops";

export default function SuppliersPage() {
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const list = useQuery({ queryKey: ["suppliers", q], queryFn: () => purchases.suppliers.list({ q: q || undefined, active: "all" }), enabled: can(PERMISSIONS.PURCHASES_VIEW) });
  if (!can(PERMISSIONS.PURCHASES_VIEW)) return <NoAccess />;
  return (
    <>
      <PageHeader title="Purchasing" sub="Order from suppliers, receive goods into stock and track what you owe">
        {can(PERMISSIONS.SUPPLIERS_MANAGE) ? (
          <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
            Add supplier
          </button>
        ) : null}
      </PageHeader>
      <PurchasingTabs />
      <input className="input mb-4 max-w-xs" type="search" placeholder="Name, phone or GSTIN" aria-label="Search suppliers" value={search} onChange={(e) => setSearch(e.target.value)} />
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Supplier</th>
                <th className="th">Contact</th>
                <th className="th">GSTIN</th>
                <th className="th">Terms</th>
                <th className="th text-right">We owe</th>
              </tr>
            </thead>
            <tbody>
              {(list.data ?? []).map((s) => (
                <tr key={s.id} className="border-t border-stone-100" data-testid="supplier-row">
                  <td className="td">
                    <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setOpenId(s.id)}>
                      {s.name}
                    </button>{" "}
                    {s.isActive ? null : <Pill>Inactive</Pill>}
                  </td>
                  <td className="td text-xs">{[s.contactPerson, s.phone ? formatPhone(s.phone) : null].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="td font-mono text-xs">{s.gstin ?? "—"}</td>
                  <td className="td text-xs">{s.paymentTermsDays ? `${s.paymentTermsDays} days` : "On delivery"}</td>
                  <td className="td text-right tabular-nums">{formatINR(s.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 ? <Empty>No suppliers yet.</Empty> : null}
        </div>
      )}
      {editing ? <SupplierForm supplier={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {openId ? <SupplierDetail id={openId} onClose={() => setOpenId(null)} onEdit={(s) => (setOpenId(null), setEditing(s))} /> : null}
    </>
  );
}

function SupplierForm({ supplier, onClose }: { supplier: Supplier | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({
    name: supplier?.name ?? "",
    contactPerson: supplier?.contactPerson ?? "",
    phone: supplier?.phone?.replace(/^\+91/, "") ?? "",
    email: supplier?.email ?? "",
    gstin: supplier?.gstin ?? "",
    address: supplier?.address ?? "",
    paymentTermsDays: String(supplier?.paymentTermsDays ?? 0),
    openingBalance: supplier?.openingBalance ?? "0",
    isActive: supplier?.isActive ?? true,
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => {
      const body = { name: d.name, contactPerson: d.contactPerson || undefined, phone: d.phone || undefined, email: d.email || undefined, gstin: d.gstin.toUpperCase() || undefined, address: d.address || undefined, paymentTermsDays: Number(d.paymentTermsDays) || 0, openingBalance: d.openingBalance || "0" };
      const r = validate(supplierSchema, body);
      if (!r.ok) throw r.errors;
      return supplier ? purchases.suppliers.update(supplier.id, { ...r.data, isActive: d.isActive }) : purchases.suppliers.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  return (
    <Modal open title={supplier ? `Edit ${supplier.name}` : "Add supplier"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <Field id="sup-name" label="Business name" value={d.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Field id="sup-contact" label="Contact person" value={d.contactPerson} error={errors.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} />
          <Field id="sup-phone" label="Mobile" inputMode="tel" value={d.phone} error={errors.phone} onChange={(e) => set({ phone: e.target.value })} />
          <Field id="sup-email" label="Email" type="email" value={d.email} error={errors.email} onChange={(e) => set({ email: e.target.value })} />
          <Field id="sup-gstin" label="GSTIN" value={d.gstin} error={errors.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />
          <Field id="sup-terms" label="Pay within (days)" inputMode="numeric" value={d.paymentTermsDays} error={errors.paymentTermsDays} onChange={(e) => set({ paymentTermsDays: e.target.value })} />
          <Field id="sup-opening" label="Opening balance we owe (₹)" inputMode="decimal" value={d.openingBalance} error={errors.openingBalance} onChange={(e) => set({ openingBalance: e.target.value })} />
        </div>
        <Field id="sup-address" label="Address" value={d.address} error={errors.address} onChange={(e) => set({ address: e.target.value })} />
        {supplier ? <Toggle checked={d.isActive} onChange={(v) => set({ isActive: v })} label="Active" /> : null}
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

function SupplierDetail({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (s: Supplier) => void }) {
  const { can } = useAuth();
  const [paying, setPaying] = useState(false);
  const q = useQuery({ queryKey: ["supplier", id], queryFn: () => purchases.suppliers.get(id) });
  const s = q.data;
  if (paying && s) return <PayForm supplierId={s.id} onClose={() => setPaying(false)} />;
  return (
    <Modal open wide title={s?.name ?? "Supplier"} onClose={onClose}>
      <ErrorText error={q.error} />
      {!s ? (
        <Skeleton />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              We owe <strong className="tabular-nums">{formatINR(s.outstanding)}</strong>
            </span>
            <span className="text-stone-500">{[s.contactPerson, s.phone ? formatPhone(s.phone) : null, s.email, s.gstin].filter(Boolean).join(" · ")}</span>
            <span className="ml-auto flex gap-2">
              {can(PERMISSIONS.SUPPLIERS_MANAGE) ? (
                <button type="button" className="btn-ghost" onClick={() => onEdit(s)}>
                  Edit
                </button>
              ) : null}
              {can(PERMISSIONS.SUPPLIER_PAYMENTS) ? (
                <button type="button" className="btn-primary" onClick={() => setPaying(true)}>
                  Record payment
                </button>
              ) : null}
            </span>
          </div>
          <h3 className="font-semibold">Bills</h3>
          <table className="w-full text-sm">
            <tbody>
              {s.invoices.map((b) => (
                <tr key={b.id} className="border-t border-stone-100">
                  <td className="td">{b.invoiceNumber}</td>
                  <td className="td text-xs">{formatDay(b.invoiceDate)}</td>
                  <td className="td text-right tabular-nums">{formatINR(b.total)}</td>
                  <td className="td text-right tabular-nums">{Number(b.due) > 0 ? `${formatINR(b.due)} due` : "Paid"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.invoices.length === 0 ? <p className="text-sm text-stone-500">No bills yet.</p> : null}
          <h3 className="font-semibold">Payments</h3>
          <table className="w-full text-sm">
            <tbody>
              {s.payments.map((p) => (
                <tr key={p.id} className="border-t border-stone-100">
                  <td className="td text-xs">{formatDay(p.paidAt)}</td>
                  <td className="td">{p.reference ?? p.method}</td>
                  <td className="td text-xs text-stone-500">{p.allocations.map((a) => a.invoiceNumber).join(", ") || "Advance"}</td>
                  <td className="td text-right tabular-nums">{formatINR(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {s.payments.length === 0 ? <p className="text-sm text-stone-500">No payments yet.</p> : null}
        </div>
      )}
    </Modal>
  );
}
