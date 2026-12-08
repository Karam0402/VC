"use client";
import { formatDateTime, formatINR, type Coupon } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { couponSchema, updateCouponSchema } from "@erp/validation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Pill, Skeleton, Toggle } from "@/components/ui";
import { admin } from "@/lib/api";
import { flattenCategories } from "@/lib/categories";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

interface Draft {
  code: string;
  title: string;
  description: string;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: string;
  maxDiscount: string;
  minOrderValue: string;
  scope: "ORDER" | "PRODUCT" | "CATEGORY";
  productIds: string[];
  categoryIds: string[];
  firstOrderOnly: boolean;
  usageLimitTotal: string;
  usageLimitPerUser: string;
  validOnline: boolean;
  validInPos: boolean;
  isPublic: boolean;
  startsAt: string;
  expiresAt: string;
  isActive: boolean;
}

const toLocal = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16);
const fromLocal = (v: string) => (v ? `${v}:00+05:30` : "");

function blank(): Draft {
  const now = new Date();
  return {
    code: "",
    title: "",
    description: "",
    discountType: "PERCENTAGE",
    discountValue: "",
    maxDiscount: "",
    minOrderValue: "0",
    scope: "ORDER",
    productIds: [],
    categoryIds: [],
    firstOrderOnly: false,
    usageLimitTotal: "",
    usageLimitPerUser: "1",
    validOnline: true,
    validInPos: false,
    isPublic: true,
    startsAt: toLocal(now.toISOString()),
    expiresAt: toLocal(new Date(now.getTime() + 30 * 86400_000).toISOString()),
    isActive: true,
  };
}

function fromCoupon(c: Coupon): Draft {
  return {
    code: c.code,
    title: c.title,
    description: c.description ?? "",
    discountType: c.discountType,
    discountValue: c.discountValue,
    maxDiscount: c.maxDiscount ?? "",
    minOrderValue: c.minOrderValue,
    scope: c.scope,
    productIds: c.productIds,
    categoryIds: c.categoryIds,
    firstOrderOnly: c.firstOrderOnly,
    usageLimitTotal: c.usageLimitTotal ? String(c.usageLimitTotal) : "",
    usageLimitPerUser: c.usageLimitPerUser ? String(c.usageLimitPerUser) : "",
    validOnline: c.validOnline,
    validInPos: c.validInPos,
    isPublic: c.isPublic,
    startsAt: toLocal(c.startsAt),
    expiresAt: toLocal(c.expiresAt),
    isActive: c.isActive,
  };
}

function toBody(d: Draft) {
  return {
    code: d.code.trim().toUpperCase(),
    title: d.title,
    description: d.description.trim() || null,
    discountType: d.discountType,
    discountValue: d.discountValue.trim(),
    maxDiscount: d.discountType === "PERCENTAGE" && d.maxDiscount.trim() ? d.maxDiscount.trim() : null,
    minOrderValue: d.minOrderValue.trim() || "0",
    scope: d.scope,
    productIds: d.scope === "PRODUCT" ? d.productIds : [],
    categoryIds: d.scope === "CATEGORY" ? d.categoryIds : [],
    firstOrderOnly: d.firstOrderOnly,
    usageLimitTotal: d.usageLimitTotal ? Number(d.usageLimitTotal) : null,
    usageLimitPerUser: d.usageLimitPerUser ? Number(d.usageLimitPerUser) : null,
    validOnline: d.validOnline,
    validInPos: d.validInPos,
    isPublic: d.isPublic,
    startsAt: fromLocal(d.startsAt),
    expiresAt: fromLocal(d.expiresAt),
    isActive: d.isActive,
  };
}

function describe(c: Coupon) {
  const off = c.discountType === "PERCENTAGE" ? `${Number(c.discountValue)}% off${c.maxDiscount ? ` (up to ${formatINR(c.maxDiscount)})` : ""}` : `${formatINR(c.discountValue)} off`;
  return `${off}${Number(c.minOrderValue) > 0 ? ` on ${formatINR(c.minOrderValue)}+` : ""}`;
}

function state(c: Coupon): { label: string; tone: "green" | "stone" | "amber" | "red" } {
  const now = Date.now();
  if (!c.isActive) return { label: "Off", tone: "stone" };
  if (new Date(c.startsAt).getTime() > now) return { label: "Scheduled", tone: "amber" };
  if (new Date(c.expiresAt).getTime() < now) return { label: "Expired", tone: "stone" };
  if (c.usageLimitTotal && c.usedCount >= c.usageLimitTotal) return { label: "Used up", tone: "red" };
  return { label: "Live", tone: "green" };
}

function ProductPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const results = useQuery({ queryKey: ["coupon-products", q], queryFn: () => admin.products.list({ q, pageSize: 8, status: "active" }), enabled: q.length >= 2, placeholderData: keepPreviousData });
  return (
    <div>
      <input className="input" type="search" placeholder="Search products to add" aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} />
      {q.length >= 2 ? (
        <ul className="mt-1 max-h-40 overflow-y-auto rounded border border-stone-200">
          {results.data?.data.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full px-3 py-1.5 text-left text-sm hover:bg-stone-50 disabled:text-stone-400"
                disabled={value.includes(p.id)}
                onClick={() => {
                  setNames({ ...names, [p.id]: p.name });
                  onChange([...value, p.id]);
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-xs">
            {names[id] ?? "Product"}
            <button type="button" aria-label="Remove" onClick={() => onChange(value.filter((x) => x !== id))}>
              ✕
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

export default function CouponsPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.COUPONS_MANAGE);
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["admin-coupons", page], queryFn: () => admin.coupons.list({ page, pageSize: 25 }), placeholderData: keepPreviousData, enabled: allowed });
  const categories = useQuery({ queryKey: ["admin-categories"], queryFn: admin.categories.tree, enabled: allowed });
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [toDelete, setToDelete] = useState<Coupon | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-coupons"] });

  const save = useMutation({
    mutationFn: async ({ id, draft }: { id: string | null; draft: Draft }) => {
      const body = toBody(draft);
      if (id) {
        const r = validate(updateCouponSchema, body);
        if (!r.ok) throw r.errors;
        return admin.coupons.update(id, r.data);
      }
      const r = validate(couponSchema, body);
      if (!r.ok) throw r.errors;
      return admin.coupons.create(r.data);
    },
    onSuccess: () => {
      setEditing(null);
      return refresh();
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const toggle = useMutation({ mutationFn: (c: Coupon) => admin.coupons.update(c.id, { isActive: !c.isActive }), onSettled: refresh });
  const remove = useMutation({
    mutationFn: (id: string) => admin.coupons.remove(id),
    onSuccess: () => {
      setToDelete(null);
      return refresh();
    },
  });

  if (!allowed) return <NoAccess />;
  const d = editing?.draft;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => editing && setEditing({ ...editing, draft: { ...editing.draft, [k]: v } });
  const open = (id: string | null, draft: Draft) => {
    setErrors({});
    setEditing({ id, draft });
  };

  return (
    <>
      <PageHeader title="Coupons" sub="Times are India time.">
        <button type="button" className="btn-primary" onClick={() => open(null, blank())}>
          New coupon
        </button>
      </PageHeader>
      <ErrorText error={list.error ?? toggle.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Code</th>
                <th className="th">Offer</th>
                <th className="th">Valid</th>
                <th className="th text-right">Used</th>
                <th className="th">Status</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((c) => {
                const s = state(c);
                return (
                  <tr key={c.id} className="border-t border-stone-100" data-testid="coupon-row">
                    <td className="td">
                      <span className="font-mono font-semibold">{c.code}</span>
                      <div className="text-xs text-stone-500">{c.title}</div>
                    </td>
                    <td className="td">
                      {describe(c)}
                      <div className="text-xs text-stone-500">
                        {[c.scope === "ORDER" ? "Whole order" : c.scope === "PRODUCT" ? `${c.productIds.length} products` : `${c.categoryIds.length} categories`, c.firstOrderOnly ? "First order only" : null, c.validOnline ? "Online" : null, c.validInPos ? "Counter" : null, c.isPublic ? null : "Hidden"].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="td text-xs">
                      {formatDateTime(c.startsAt)}
                      <br />
                      to {formatDateTime(c.expiresAt)}
                    </td>
                    <td className="td text-right tabular-nums">
                      {c.usedCount}
                      {c.usageLimitTotal ? ` / ${c.usageLimitTotal}` : ""}
                    </td>
                    <td className="td">
                      <Pill tone={s.tone}>{s.label}</Pill>
                    </td>
                    <td className="td text-right whitespace-nowrap">
                      <Toggle checked={c.isActive} label={c.isActive ? "On" : "Off"} onChange={() => toggle.mutate(c)} disabled={toggle.isPending} />
                      <button type="button" className="btn-ghost" onClick={() => open(c.id, fromCoupon(c))}>
                        Edit
                      </button>
                      <button type="button" className="btn-ghost text-red-700" onClick={() => setToDelete(c)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>No coupons yet.</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}

      <Modal open={!!editing} wide title={editing?.id ? `Edit ${editing.draft.code}` : "New coupon"} onClose={() => setEditing(null)}>
        {d ? (
          <form
            noValidate
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (editing) save.mutate(editing);
            }}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <Field id="cp-code" label="Code" required value={d.code} onChange={(e) => set("code", e.target.value.toUpperCase())} error={errors.code} hint="Letters and digits, e.g. DIWALI20" />
              <Field id="cp-title" label="Title" required value={d.title} onChange={(e) => set("title", e.target.value)} error={errors.title} hint="Shown to customers." />
            </div>
            <Field id="cp-desc" label="Description" value={d.description} onChange={(e) => set("description", e.target.value)} error={errors.description} maxLength={300} />
            <div className="grid gap-3 md:grid-cols-4">
              <Field id="cp-type" label="Discount" error={errors.discountType}>
                <select id="cp-type" className="input" value={d.discountType} onChange={(e) => set("discountType", e.target.value as Draft["discountType"])}>
                  <option value="PERCENTAGE">Percent off</option>
                  <option value="FIXED">Rupees off</option>
                </select>
              </Field>
              <Field id="cp-value" label={d.discountType === "PERCENTAGE" ? "Percent" : "Amount (₹)"} inputMode="decimal" required value={d.discountValue} onChange={(e) => set("discountValue", e.target.value)} error={errors.discountValue} />
              {d.discountType === "PERCENTAGE" ? <Field id="cp-max" label="Max discount (₹)" inputMode="decimal" value={d.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} error={errors.maxDiscount} hint="Empty means no cap." /> : null}
              <Field id="cp-min" label="Min order (₹)" inputMode="decimal" value={d.minOrderValue} onChange={(e) => set("minOrderValue", e.target.value)} error={errors.minOrderValue} />
            </div>
            <div>
              <Field id="cp-scope" label="Applies to" error={errors.scope ?? errors.productIds ?? errors.categoryIds}>
                <select id="cp-scope" className="input md:w-64" value={d.scope} onChange={(e) => set("scope", e.target.value as Draft["scope"])}>
                  <option value="ORDER">Whole order</option>
                  <option value="CATEGORY">Some categories</option>
                  <option value="PRODUCT">Some products</option>
                </select>
              </Field>
              {d.scope === "CATEGORY" ? (
                <div className="mt-2 grid max-h-44 gap-1 overflow-y-auto rounded border border-stone-200 p-2 md:grid-cols-2">
                  {flattenCategories(categories.data ?? []).map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-brand-600"
                        checked={d.categoryIds.includes(c.id)}
                        onChange={(e) => set("categoryIds", e.target.checked ? [...d.categoryIds, c.id] : d.categoryIds.filter((x) => x !== c.id))}
                      />
                      {c.label}
                    </label>
                  ))}
                </div>
              ) : null}
              {d.scope === "PRODUCT" ? (
                <div className="mt-2">
                  <ProductPicker value={d.productIds} onChange={(ids) => set("productIds", ids)} />
                </div>
              ) : null}
            </div>
            <div className="grid gap-3 md:grid-cols-4">
              <Field id="cp-start" label="Starts" type="datetime-local" required value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} error={errors.startsAt} />
              <Field id="cp-end" label="Ends" type="datetime-local" required value={d.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} error={errors.expiresAt} />
              <Field id="cp-total" label="Total uses" type="number" min={1} value={d.usageLimitTotal} onChange={(e) => set("usageLimitTotal", e.target.value)} error={errors.usageLimitTotal} hint="Empty means no limit." />
              <Field id="cp-per" label="Uses per customer" type="number" min={1} value={d.usageLimitPerUser} onChange={(e) => set("usageLimitPerUser", e.target.value)} error={errors.usageLimitPerUser} hint="Empty means no limit." />
            </div>
            <fieldset className="grid gap-2 rounded-lg border border-stone-200 p-3 md:grid-cols-3">
              <legend className="px-1 text-sm font-medium">Rules</legend>
              {(
                [
                  ["validOnline", "Website and app"],
                  ["validInPos", "Counter (POS)"],
                  ["isPublic", "Show on offers page"],
                  ["firstOrderOnly", "First order only"],
                  ["isActive", "On"],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-brand-600" checked={d[k]} onChange={(e) => set(k, e.target.checked)} /> {l}
                </label>
              ))}
            </fieldset>
            <FormError message={errors._} />
            <button type="submit" className="btn-primary" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save coupon"}
            </button>
          </form>
        ) : null}
      </Modal>
      <Modal open={!!toDelete} title={`Delete ${toDelete?.code ?? ""}?`} onClose={() => setToDelete(null)}>
        <p className="mb-3 text-sm text-stone-600">Customers can no longer use it. Orders that already used it are not affected.</p>
        <ErrorText error={remove.error} />
        <button type="button" className="btn-danger" disabled={remove.isPending} onClick={() => toDelete && remove.mutate(toDelete.id)}>
          Delete coupon
        </button>
      </Modal>
    </>
  );
}
