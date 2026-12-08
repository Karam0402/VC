"use client";
import { formatDateTime, formatDay, formatINR, type StockItemDetail } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { stockAdjustmentSchema, stockCountSchema, wastageReasons, wastageSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton, Toggle } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { inventory, MOVEMENT_LABEL, qty, WASTAGE_LABEL } from "@/lib/ops";

type Action = "adjust" | "count" | "wastage" | "edit" | null;

export default function StockItemPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const [action, setAction] = useState<Action>(null);
  const q = useQuery({ queryKey: ["stock-item", id], queryFn: () => inventory.item(id), enabled: can(PERMISSIONS.INVENTORY_VIEW) });
  if (!can(PERMISSIONS.INVENTORY_VIEW)) return <NoAccess />;
  if (q.error) return <ErrorText error={q.error} />;
  if (!q.data) return <Skeleton h="h-96" />;
  const i = q.data;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/inventory" className="text-brand-700 hover:underline">
          ← Stock
        </Link>
      </p>
      <PageHeader title={i.name} sub={[i.sku, i.kind === "FINISHED_PRODUCT" ? "Ready product" : i.kind === "PACKAGING" ? "Packaging" : (i.category ?? "Raw material")].join(" · ")}>
        {can(PERMISSIONS.INVENTORY_ADJUST) ? (
          <>
            <button type="button" className="btn-outline" onClick={() => setAction("count")}>
              Count stock
            </button>
            <button type="button" className="btn-outline" onClick={() => setAction("adjust")}>
              Add or remove
            </button>
          </>
        ) : null}
        {can(PERMISSIONS.INVENTORY_WASTAGE) ? (
          <button type="button" className="btn-outline" onClick={() => setAction("wastage")}>
            Record wastage
          </button>
        ) : null}
        {can(PERMISSIONS.INVENTORY_ADJUST) ? (
          <button type="button" className="btn-ghost" onClick={() => setAction("edit")}>
            Edit
          </button>
        ) : null}
      </PageHeader>

      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <Tile label="In stock" value={qty(i.onHand, i.unitLabel)} testId="on-hand" />
        <Tile label="Usable (not expired)" value={qty(i.available, i.unitLabel)} warn={i.low} note={i.low ? "Below reorder level" : undefined} />
        <Tile label="Average cost" value={i.averageCost ? `${formatINR(i.averageCost)} / ${i.unitLabel}` : "—"} note={i.lastPurchasePrice ? `Last bought at ${formatINR(i.lastPurchasePrice)}` : undefined} />
        <Tile label="Value" value={i.stockValue ? formatINR(i.stockValue) : "—"} />
      </div>
      {i.ingredient && (i.ingredient.containsEgg || i.ingredient.isAllergen || i.ingredient.storageNotes) ? (
        <p className="mb-4 flex flex-wrap gap-2 text-sm">
          {i.ingredient.containsEgg ? <Pill tone="amber">Contains egg</Pill> : null}
          {i.ingredient.isAllergen ? <Pill tone="red">Allergen</Pill> : null}
          {i.ingredient.storageNotes ? <span className="text-stone-600">Storage: {i.ingredient.storageNotes}</span> : null}
        </p>
      ) : null}

      <h2 className="mb-2 font-semibold">Batches</h2>
      <div className="card mb-6 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Batch</th>
              <th className="th">Made / received</th>
              <th className="th">Use by</th>
              <th className="th text-right">Left</th>
              <th className="th text-right">Cost</th>
            </tr>
          </thead>
          <tbody>
            {i.batches.map((b) => (
              <tr key={b.id} className="border-t border-stone-100" data-testid="batch-row">
                <td className="td font-mono text-xs">
                  {b.batchNumber} {b.quarantined ? <Pill tone="red">On hold</Pill> : b.expired ? <Pill tone="red">Expired</Pill> : null}
                </td>
                <td className="td text-xs">{b.manufacturedAt ? formatDateTime(b.manufacturedAt) : "—"}</td>
                <td className="td text-xs">{b.expiresAt ? formatDateTime(b.expiresAt) : "No expiry"}</td>
                <td className="td text-right tabular-nums">
                  {qty(b.remaining)} <span className="text-stone-500">of {qty(b.initial, i.unitLabel)}</span>
                </td>
                <td className="td text-right tabular-nums">{b.unitCost ? formatINR(b.unitCost) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {i.batches.length === 0 ? <Empty>No dated batches. Stock without an expiry is kept as one pool.</Empty> : null}
      </div>

      <h2 className="mb-2 font-semibold">Stock ledger (last 50)</h2>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">When</th>
              <th className="th">What</th>
              <th className="th text-right">Change</th>
              <th className="th text-right">Balance</th>
              <th className="th">By</th>
            </tr>
          </thead>
          <tbody>
            {i.movements.map((m) => (
              <tr key={m.id} className="border-t border-stone-100" data-testid="movement-row">
                <td className="td text-xs whitespace-nowrap">{formatDateTime(m.at)}</td>
                <td className="td">
                  {MOVEMENT_LABEL[m.type] ?? m.type}
                  <div className="text-xs text-stone-500">{[m.reason, m.batch ? `Batch ${m.batch}` : null].filter(Boolean).join(" · ")}</div>
                </td>
                <td className={`td text-right tabular-nums ${Number(m.quantity) < 0 ? "text-red-700" : "text-green-800"}`}>
                  {Number(m.quantity) > 0 ? "+" : ""}
                  {qty(m.quantity)}
                </td>
                <td className="td text-right tabular-nums">{qty(m.balanceAfter)}</td>
                <td className="td text-xs">{m.by ?? "System"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {i.movements.length === 0 ? <Empty>No stock has moved yet.</Empty> : null}
      </div>

      {action === "adjust" ? <AdjustForm item={i} onClose={() => setAction(null)} /> : null}
      {action === "count" ? <CountForm item={i} onClose={() => setAction(null)} /> : null}
      {action === "wastage" ? <WastageForm item={i} onClose={() => setAction(null)} /> : null}
      {action === "edit" ? <EditForm item={i} onClose={() => setAction(null)} /> : null}
    </>
  );
}

function Tile({ label, value, note, warn, testId }: { label: string; value: string; note?: string; warn?: boolean; testId?: string }) {
  return (
    <div className={`card p-4 ${warn ? "border-amber-400" : ""}`}>
      <p className="text-xs text-stone-500">{label}</p>
      <p className="text-xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </p>
      {note ? <p className="text-xs text-stone-500">{note}</p> : null}
    </div>
  );
}

function useSaved(id: string, onClose: () => void) {
  const qc = useQueryClient();
  return (data: StockItemDetail) => {
    qc.setQueryData(["stock-item", id], data);
    void qc.invalidateQueries({ queryKey: ["stock"] });
    onClose();
  };
}

function Actions({ pending, label, onClose }: { pending: boolean; label: string; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button type="button" className="btn-ghost" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn-primary" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
    </div>
  );
}

function AdjustForm({ item, onClose }: { item: StockItemDetail; onClose: () => void }) {
  const saved = useSaved(item.id, onClose);
  const [d, setD] = useState({ direction: "IN" as "IN" | "OUT", quantity: "", reason: "", unitCost: item.averageCost ? String(Number(item.averageCost)) : "", opening: item.movements.length === 0, expiresAt: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => {
      const r = validate(stockAdjustmentSchema, {
        inventoryItemId: item.id,
        direction: d.direction,
        quantity: d.quantity,
        reason: d.reason || (d.opening ? "Opening stock" : ""),
        opening: d.direction === "IN" && d.opening,
        ...(d.direction === "IN" && d.unitCost ? { unitCost: d.unitCost } : {}),
        ...(d.direction === "IN" && d.expiresAt ? { batch: { expiresAt: d.expiresAt } } : {}),
      });
      if (!r.ok) throw r.errors;
      return inventory.adjust(r.data);
    },
    onSuccess: saved,
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open title={`Add or remove ${item.name}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <div className="flex gap-4 text-sm">
          <label className="inline-flex items-center gap-2">
            <input type="radio" name="dir" checked={d.direction === "IN"} onChange={() => setD({ ...d, direction: "IN" })} /> Add stock
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="radio" name="dir" checked={d.direction === "OUT"} onChange={() => setD({ ...d, direction: "OUT" })} /> Remove stock
          </label>
        </div>
        <Field id="adj-qty" label={`Quantity (${item.unitLabel})`} inputMode="decimal" value={d.quantity} error={errors.quantity} onChange={(e) => setD({ ...d, quantity: e.target.value })} />
        {d.direction === "IN" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field id="adj-cost" label={`Cost per ${item.unitLabel} (₹)`} inputMode="decimal" value={d.unitCost} error={errors.unitCost} onChange={(e) => setD({ ...d, unitCost: e.target.value })} />
              {item.isPerishable ? <Field id="adj-exp" label="Use by" type="date" value={d.expiresAt} error={errors["batch.expiresAt"]} onChange={(e) => setD({ ...d, expiresAt: e.target.value })} /> : null}
            </div>
            <Toggle checked={d.opening} onChange={(v) => setD({ ...d, opening: v })} label="This is opening stock" />
          </>
        ) : (
          <p className="text-xs text-stone-500">For spoilt or damaged goods use “Record wastage” instead, so the loss shows in reports.</p>
        )}
        <Field id="adj-reason" label="Reason" value={d.reason} error={errors.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} placeholder={d.opening ? "Opening stock" : "e.g. Found extra in cold room"} />
        <Actions pending={m.isPending} label="Save" onClose={onClose} />
      </form>
    </Modal>
  );
}

function CountForm({ item, onClose }: { item: StockItemDetail; onClose: () => void }) {
  const saved = useSaved(item.id, onClose);
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("Weekly stock count");
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: async () => {
      const r = validate(stockCountSchema, { inventoryItemId: item.id, countedQuantity: counted, reason });
      if (!r.ok) throw r.errors;
      return (await inventory.count(r.data)).item;
    },
    onSuccess: saved,
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const diff = counted !== "" && !Number.isNaN(Number(counted)) ? Number(counted) - Number(item.onHand) : null;
  return (
    <Modal open title={`Count ${item.name}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <p className="text-sm text-stone-600">The system shows {qty(item.onHand, item.unitLabel)}. Enter what is physically there.</p>
        <Field id="count-qty" label={`Counted (${item.unitLabel})`} inputMode="decimal" value={counted} error={errors.countedQuantity} onChange={(e) => setCounted(e.target.value)} />
        {diff !== null && diff !== 0 ? (
          <p className={`text-sm ${diff < 0 ? "text-red-700" : "text-green-800"}`} role="status">
            {diff < 0 ? `${qty(-diff, item.unitLabel)} short` : `${qty(diff, item.unitLabel)} extra`}: the stock will be corrected.
          </p>
        ) : null}
        <Field id="count-reason" label="Note" value={reason} error={errors.reason} onChange={(e) => setReason(e.target.value)} />
        <Actions pending={m.isPending} label="Save count" onClose={onClose} />
      </form>
    </Modal>
  );
}

function WastageForm({ item, onClose }: { item: StockItemDetail; onClose: () => void }) {
  const saved = useSaved(item.id, onClose);
  const [d, setD] = useState({ quantity: "", reason: "DAMAGED" as (typeof wastageReasons)[number], notes: "", batchId: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => {
      const r = validate(wastageSchema, { inventoryItemId: item.id, quantity: d.quantity, reason: d.reason, notes: d.notes || undefined, batchId: d.batchId || undefined });
      if (!r.ok) throw r.errors;
      return inventory.wastage(r.data);
    },
    onSuccess: saved,
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open title={`Wastage: ${item.name}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <div className="grid grid-cols-2 gap-3">
          <Field id="waste-qty" label={`Quantity (${item.unitLabel})`} inputMode="decimal" value={d.quantity} error={errors.quantity} onChange={(e) => setD({ ...d, quantity: e.target.value })} />
          <Field id="waste-reason" label="Why" error={errors.reason}>
            <select id="waste-reason" className="input" value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value as typeof d.reason })}>
              {wastageReasons.map((r) => (
                <option key={r} value={r}>
                  {WASTAGE_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {item.batches.length ? (
          <Field id="waste-batch" label="From batch" hint="Leave as “oldest first” if you are not sure">
            <select id="waste-batch" className="input" value={d.batchId} onChange={(e) => setD({ ...d, batchId: e.target.value })}>
              <option value="">Oldest first</option>
              {item.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchNumber} ({qty(b.remaining, item.unitLabel)} left{b.expiresAt ? `, use by ${formatDay(b.expiresAt.slice(0, 10))}` : ""})
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field id="waste-notes" label="Notes" value={d.notes} error={errors.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} />
        <Actions pending={m.isPending} label="Record wastage" onClose={onClose} />
      </form>
    </Modal>
  );
}

function EditForm({ item, onClose }: { item: StockItemDetail; onClose: () => void }) {
  const saved = useSaved(item.id, onClose);
  const finished = item.kind === "FINISHED_PRODUCT";
  const [d, setD] = useState({ name: item.name, reorderLevel: qty(item.reorderLevel), reorderQuantity: item.reorderQuantity ? qty(item.reorderQuantity) : "", isPerishable: item.isPerishable, shelfLifeDays: item.shelfLifeHours ? String(item.shelfLifeHours / 24) : "", isActive: item.isActive });
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () =>
      inventory.updateItem(item.id, {
        ...(finished ? {} : { name: d.name }),
        reorderLevel: d.reorderLevel === "—" || d.reorderLevel === "" ? "0" : d.reorderLevel,
        reorderQuantity: d.reorderQuantity || null,
        isPerishable: d.isPerishable,
        shelfLifeHours: d.isPerishable && d.shelfLifeDays ? Math.round(Number(d.shelfLifeDays) * 24) : null,
        isActive: d.isActive,
      }),
    onSuccess: saved,
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <Modal open title={`Edit ${item.name}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        {finished ? <p className="text-sm text-stone-600">Name, SKU and price are managed on the product page.</p> : <Field id="edit-name" label="Name" value={d.name} error={errors.name} onChange={(e) => setD({ ...d, name: e.target.value })} />}
        <div className="grid grid-cols-2 gap-3">
          <Field id="edit-reorder" label={`Reorder when below (${item.unitLabel})`} inputMode="decimal" value={d.reorderLevel} error={errors.reorderLevel} onChange={(e) => setD({ ...d, reorderLevel: e.target.value })} />
          <Field id="edit-reorder-qty" label={`Usual order (${item.unitLabel})`} inputMode="decimal" value={d.reorderQuantity} error={errors.reorderQuantity} onChange={(e) => setD({ ...d, reorderQuantity: e.target.value })} />
        </div>
        <Toggle checked={d.isPerishable} onChange={(v) => setD({ ...d, isPerishable: v })} label="Perishable (track expiry dates)" />
        {d.isPerishable ? <Field id="edit-shelf" label="Usual shelf life (days)" inputMode="decimal" value={d.shelfLifeDays} error={errors.shelfLifeHours} onChange={(e) => setD({ ...d, shelfLifeDays: e.target.value })} /> : null}
        <Toggle checked={d.isActive} onChange={(v) => setD({ ...d, isActive: v })} label="In use" />
        <Actions pending={m.isPending} label="Save" onClose={onClose} />
      </form>
    </Modal>
  );
}
