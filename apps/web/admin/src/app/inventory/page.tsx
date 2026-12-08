"use client";
import { formatINR, type InventoryKind } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { inventoryItemSchema } from "@erp/validation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Pill, Skeleton, Toggle } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { inventory, qty, UNIT_OPTIONS } from "@/lib/ops";

const KINDS: Array<{ value: "" | InventoryKind; label: string }> = [
  { value: "", label: "Everything" },
  { value: "RAW_MATERIAL", label: "Raw materials" },
  { value: "PACKAGING", label: "Packaging" },
  { value: "FINISHED_PRODUCT", label: "Ready products" },
];

export default function InventoryPage() {
  const { can } = useAuth();
  const allowed = can(PERMISSIONS.INVENTORY_VIEW);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"" | InventoryKind>("");
  const [low, setLow] = useState(false);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [q, kind, low]);
  const list = useQuery({
    queryKey: ["stock", { q, kind, low, page }],
    queryFn: () => inventory.items({ q: q || undefined, kind: kind || undefined, low: low ? "true" : undefined, page, pageSize: 50 }),
    placeholderData: keepPreviousData,
    enabled: allowed,
  });
  if (!allowed) return <NoAccess />;
  const meta = list.data?.meta;
  return (
    <>
      <PageHeader title="Stock" sub="What is on the shelves and in the stores at this branch">
        <Link href="/inventory/expiring" className="btn-outline">
          Expiring
        </Link>
        <Link href="/inventory/transfers" className="btn-outline">
          Transfers
        </Link>
        {can(PERMISSIONS.INVENTORY_ADJUST) ? (
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
            Add stock item
          </button>
        ) : null}
      </PageHeader>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs text-stone-500">Stock value (at average cost)</p>
          <p className="text-2xl font-semibold tabular-nums" data-testid="stock-value">
            {meta ? formatINR(meta.stockValue) : "…"}
          </p>
        </div>
        <button type="button" className="card p-4 text-left hover:border-amber-400" onClick={() => setLow(true)}>
          <p className="text-xs text-stone-500">Low or out of stock</p>
          <p className="text-2xl font-semibold tabular-nums">{meta?.lowCount ?? "…"}</p>
        </button>
        <Link href="/inventory/expiring" className="card p-4 hover:border-amber-400">
          <p className="text-xs text-stone-500">Items expiring soon or expired</p>
          <p className="text-2xl font-semibold tabular-nums">{meta?.nearExpiryCount ?? "…"}</p>
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className="input max-w-xs" type="search" placeholder="Name, SKU or category" aria-label="Search stock" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-auto" aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        <Toggle checked={low} onChange={setLow} label="Low stock only" />
      </div>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Item</th>
                <th className="th text-right">In stock</th>
                <th className="th text-right">Usable</th>
                <th className="th text-right">Reorder at</th>
                <th className="th text-right">Avg cost</th>
                <th className="th text-right">Value</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((i) => (
                <tr key={i.id} className="border-t border-stone-100" data-testid="stock-row">
                  <td className="td">
                    <Link href={`/inventory/${i.id}`} className="font-medium text-brand-700 hover:underline">
                      {i.name}
                    </Link>{" "}
                    {i.low ? <Pill tone="amber">{Number(i.available) <= 0 ? "Out of stock" : "Low"}</Pill> : null}{" "}
                    {Number(i.expired) > 0 ? <Pill tone="red">{qty(i.expired, i.unitLabel)} expired</Pill> : Number(i.nearExpiry) > 0 ? <Pill tone="amber">{qty(i.nearExpiry, i.unitLabel)} expiring</Pill> : null}
                    <div className="text-xs text-stone-500">{[i.sku, i.kind === "FINISHED_PRODUCT" ? "Ready product" : i.kind === "PACKAGING" ? "Packaging" : i.category].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="td text-right tabular-nums">{qty(i.onHand, i.unitLabel)}</td>
                  <td className="td text-right tabular-nums">{qty(i.available, i.unitLabel)}</td>
                  <td className="td text-right tabular-nums text-stone-500">{Number(i.reorderLevel) > 0 ? qty(i.reorderLevel, i.unitLabel) : "—"}</td>
                  <td className="td text-right tabular-nums">{i.averageCost ? `${formatINR(i.averageCost)}/${i.unitLabel}` : "—"}</td>
                  <td className="td text-right tabular-nums">{i.stockValue ? formatINR(i.stockValue) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>{low ? "Nothing is running low." : "No stock items yet. Add raw materials and packaging, or mark products as “track stock”."}</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}
      <AddItem open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function AddItem({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const blank = { kind: "RAW_MATERIAL" as "RAW_MATERIAL" | "PACKAGING", name: "", sku: "", unit: "KILOGRAM", category: "", reorderLevel: "", isPerishable: false, shelfLifeDays: "", isAllergen: false, containsEgg: false, storageNotes: "" };
  const [d, setD] = useState(blank);
  const [errors, setErrors] = useState<FieldErrors>({});
  const save = useMutation({
    mutationFn: () => {
      const r = validate(inventoryItemSchema, {
        kind: d.kind,
        name: d.name,
        sku: d.sku,
        unit: d.unit,
        reorderLevel: d.reorderLevel || "0",
        isPerishable: d.isPerishable,
        shelfLifeHours: d.isPerishable && d.shelfLifeDays ? Math.round(Number(d.shelfLifeDays) * 24) : null,
        ...(d.kind === "RAW_MATERIAL" ? { category: d.category || undefined, isAllergen: d.isAllergen, containsEgg: d.containsEgg, storageNotes: d.storageNotes || undefined } : {}),
      });
      if (!r.ok) throw r.errors;
      return inventory.createItem(r.data);
    },
    onSuccess: (item) => {
      void qc.invalidateQueries({ queryKey: ["stock"] });
      setD(blank);
      onClose();
      router.push(`/inventory/${item.id}`);
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch });
  return (
    <Modal open={open} title="Add stock item" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          save.mutate();
        }}
      >
        <FormError message={errors._} />
        <div className="flex gap-4 text-sm">
          {(["RAW_MATERIAL", "PACKAGING"] as const).map((k) => (
            <label key={k} className="inline-flex items-center gap-2">
              <input type="radio" name="kind" checked={d.kind === k} onChange={() => set({ kind: k })} />
              {k === "RAW_MATERIAL" ? "Raw material" : "Packaging"}
            </label>
          ))}
        </div>
        <Field id="item-name" label="Name" value={d.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Amul butter" />
        <div className="grid grid-cols-2 gap-3">
          <Field id="item-sku" label="SKU" value={d.sku} error={errors.sku} onChange={(e) => set({ sku: e.target.value.toUpperCase() })} placeholder="RM-BUTTER" />
          <Field id="item-unit" label="Counted in" error={errors.unit}>
            <select id="item-unit" className="input" value={d.unit} onChange={(e) => set({ unit: e.target.value })}>
              {UNIT_OPTIONS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field id="item-reorder" label="Reorder when below" inputMode="decimal" value={d.reorderLevel} error={errors.reorderLevel} onChange={(e) => set({ reorderLevel: e.target.value })} hint="Leave empty for no alert" />
          {d.kind === "RAW_MATERIAL" ? <Field id="item-category" label="Category" value={d.category} error={errors.category} onChange={(e) => set({ category: e.target.value })} placeholder="Dairy, Flour, Fruit…" /> : null}
        </div>
        <Toggle checked={d.isPerishable} onChange={(v) => set({ isPerishable: v })} label="Perishable (track expiry dates)" />
        {d.isPerishable ? <Field id="item-shelf" label="Usual shelf life (days)" inputMode="decimal" value={d.shelfLifeDays} error={errors.shelfLifeHours} onChange={(e) => set({ shelfLifeDays: e.target.value })} /> : null}
        {d.kind === "RAW_MATERIAL" ? (
          <div className="flex flex-wrap gap-4">
            <Toggle checked={d.containsEgg} onChange={(v) => set({ containsEgg: v })} label="Contains egg" />
            <Toggle checked={d.isAllergen} onChange={(v) => set({ isAllergen: v })} label="Allergen (nuts, gluten…)" />
          </div>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Add item"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
