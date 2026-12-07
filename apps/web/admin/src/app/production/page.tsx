"use client";
import { formatDay, formatDateTime, formatINR, type ProductionOrder, type ProductionStatus } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { productionOrderSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { istToday, production, qty } from "@/lib/ops";

const STATUS: Record<ProductionStatus, { label: string; tone: "stone" | "amber" | "green" | "red" | "brand" }> = {
  PLANNED: { label: "Planned", tone: "stone" },
  IN_PROGRESS: { label: "Baking", tone: "brand" },
  COMPLETED: { label: "Awaiting check", tone: "amber" },
  QUALITY_CHECKED: { label: "Failed check", tone: "red" },
  READY_FOR_SALE: { label: "Ready for sale", tone: "green" },
  CANCELLED: { label: "Cancelled", tone: "stone" },
};

type Line = { variantId: string; name: string; plannedQuantity: string; orderItemId?: string; notes?: string };

export default function ProductionPage() {
  const { can } = useAuth();
  const [date, setDate] = useState(istToday());
  const [creating, setCreating] = useState<Line[] | null>(null);
  const [completing, setCompleting] = useState<ProductionOrder | null>(null);
  const allowed = can(PERMISSIONS.PRODUCTION_VIEW);
  const orders = useQuery({ queryKey: ["production-orders", date], queryFn: () => production.orders.list({ date, pageSize: 100 }), enabled: allowed });
  const plan = useQuery({ queryKey: ["production-plan", date], queryFn: () => production.plan(date), enabled: allowed });
  if (!allowed) return <NoAccess />;
  const manage = can(PERMISSIONS.PRODUCTION_MANAGE);
  const p = plan.data;
  return (
    <>
      <PageHeader title="Production" sub="Plan the day's baking, take ingredients from the stores and put finished goods on the shelf">
        <Link href="/production/recipes" className="btn-outline">
          Recipes
        </Link>
        {manage ? (
          <button type="button" className="btn-primary" onClick={() => setCreating([])}>
            New production order
          </button>
        ) : null}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-outline" onClick={() => setDate(istToday())}>
          Today
        </button>
        <button type="button" className="btn-outline" onClick={() => setDate(istToday(1))}>
          Tomorrow
        </button>
        <input className="input w-auto" type="date" aria-label="Day" value={date} onChange={(e) => setDate(e.target.value || istToday())} />
        <span className="text-sm text-stone-600">{formatDay(date)}</span>
      </div>

      {p && (p.customerOrders.length || p.restock.length) ? (
        <section className="card mb-5 p-4" aria-label="To plan" data-testid="plan">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">Still to plan</h2>
            {manage ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() =>
                  setCreating([
                    ...p.customerOrders.map((c) => ({ variantId: c.variantId, name: c.name, plannedQuantity: String(c.quantity), orderItemId: c.orderItemId, notes: c.cake?.message ? `Message: ${c.cake.message}` : undefined })),
                    ...p.restock.map((r) => ({ variantId: r.variantId, name: r.name, plannedQuantity: r.suggested })),
                  ])
                }
              >
                Plan all of this
              </button>
            ) : null}
          </div>
          {p.customerOrders.length ? (
            <>
              <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Customer orders</p>
              <ul className="mb-3 text-sm">
                {p.customerOrders.map((c) => (
                  <li key={c.orderItemId} className="py-0.5">
                    {c.quantity} × {c.name}
                    {c.cake ? (
                      <span className="text-stone-500">
                        {" "}
                        · {c.cake.weightKg} kg {c.cake.flavour ?? ""}
                        {c.cake.eggless ? ", eggless" : ""}
                        {c.cake.message ? `, “${c.cake.message}”` : ""}
                      </span>
                    ) : null}{" "}
                    <span className="text-xs text-stone-500">
                      for {c.order.orderNumber}
                      {c.order.scheduledFor ? ` at ${formatDateTime(c.order.scheduledFor)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {p.restock.length ? (
            <>
              <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Shelf running low</p>
              <ul className="text-sm">
                {p.restock.map((r) => (
                  <li key={r.variantId} className="py-0.5">
                    {r.name}: {qty(r.available)} left (reorder at {qty(r.reorderLevel)}), make <strong>{qty(r.suggested)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : null}

      <ErrorText error={orders.error ?? plan.error} />
      {orders.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="space-y-3">
          {(orders.data?.data ?? []).map((o) => (
            <ProductionCard key={o.id} order={o} onComplete={() => setCompleting(o)} />
          ))}
          {orders.data?.data.length === 0 ? (
            <div className="card">
              <Empty>Nothing planned for this day.</Empty>
            </div>
          ) : null}
        </div>
      )}
      {creating ? <NewProduction date={date} initial={creating} onClose={() => setCreating(null)} /> : null}
      {completing ? <CompleteForm order={completing} onClose={() => setCompleting(null)} /> : null}
    </>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["production-orders"] });
    void qc.invalidateQueries({ queryKey: ["production-plan"] });
    void qc.invalidateQueries({ queryKey: ["stock"] });
  };
}

function ProductionCard({ order: o, onComplete }: { order: ProductionOrder; onComplete: () => void }) {
  const { can } = useAuth();
  const refresh = useRefresh();
  const [qcNotes, setQcNotes] = useState("");
  const act = useMutation({
    mutationFn: (a: "start" | "cancel" | "pass" | "fail") => (a === "pass" || a === "fail" ? production.orders.qualityCheck(o.id, { passed: a === "pass", notes: qcNotes || undefined }) : production.orders[a](o.id)),
    onSuccess: refresh,
  });
  const record = can(PERMISSIONS.PRODUCTION_RECORD_USAGE, PERMISSIONS.PRODUCTION_MANAGE);
  const shortages = o.requirements.filter((r) => r.short);
  return (
    <div className="card p-4" data-testid="production-order">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold">{o.productionNumber}</span>
        <Pill tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Pill>
        {o.priority === "HIGH" || o.priority === "URGENT" ? <Pill tone="red">{o.priority === "URGENT" ? "Urgent" : "High priority"}</Pill> : null}
        {o.assignedTo ? <span className="text-xs text-stone-500">by {o.assignedTo}</span> : null}
      </div>
      <ul className="mt-2 text-sm">
        {o.items.map((i) => (
          <li key={i.id} className="py-0.5">
            <strong>{qty(i.plannedQuantity)}</strong> × {i.product.name} ({i.variant.name}){i.recipe ? null : <span className="text-amber-800"> · no recipe, ingredients won&apos;t be deducted</span>}
            {i.forOrder ? <span className="text-xs text-stone-500"> · for {i.forOrder.orderNumber}</span> : null}
            {i.notes ? <span className="text-xs text-stone-500"> · {i.notes}</span> : null}
            {Number(i.producedQuantity) || Number(i.rejectedQuantity) ? (
              <span className="text-xs text-stone-600">
                {" "}
                · made {qty(i.producedQuantity)}
                {Number(i.rejectedQuantity) ? `, rejected ${qty(i.rejectedQuantity)}` : ""}
                {i.unitCost ? ` at ${formatINR(i.unitCost)} each` : ""}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {o.requirements.length && (o.status === "PLANNED" || o.status === "IN_PROGRESS") ? (
        <details className="mt-2 text-sm" open={shortages.length > 0}>
          <summary className={`cursor-pointer ${shortages.length ? "font-medium text-red-800" : "text-stone-600"}`}>{shortages.length ? `${shortages.length} ingredient${shortages.length > 1 ? "s" : ""} short` : "Ingredients from the stores"}</summary>
          <ul className="mt-1">
            {o.requirements.map((r) => (
              <li key={r.inventoryItemId} className={r.short ? "text-red-800" : ""}>
                {r.name}: need {qty(r.needed, r.unitLabel)}, have {qty(r.available, r.unitLabel)}
                {r.short ? ` (short ${qty(r.short, r.unitLabel)})` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <ErrorText error={act.error} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {o.status === "PLANNED" && record ? (
          <button type="button" className="btn-outline" disabled={act.isPending} onClick={() => act.mutate("start")}>
            Start baking
          </button>
        ) : null}
        {(o.status === "PLANNED" || o.status === "IN_PROGRESS") && record ? (
          <button type="button" className="btn-primary" onClick={onComplete}>
            Record what was made
          </button>
        ) : null}
        {(o.status === "PLANNED" || o.status === "IN_PROGRESS") && can(PERMISSIONS.PRODUCTION_MANAGE) ? (
          <button type="button" className="btn-ghost" disabled={act.isPending} onClick={() => act.mutate("cancel")}>
            Cancel
          </button>
        ) : null}
        {o.status === "COMPLETED" && can(PERMISSIONS.PRODUCTION_QUALITY_CHECK) ? (
          <>
            <input className="input max-w-xs" aria-label="Quality notes" placeholder="Quality notes (optional)" value={qcNotes} onChange={(e) => setQcNotes(e.target.value)} />
            <button type="button" className="btn-primary" disabled={act.isPending} onClick={() => act.mutate("pass")}>
              Passed: ready for sale
            </button>
            <button type="button" className="btn-danger" disabled={act.isPending} onClick={() => act.mutate("fail")}>
              Failed: write off
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

function NewProduction({ date, initial, onClose }: { date: string; initial: Line[]; onClose: () => void }) {
  const refresh = useRefresh();
  const products = useQuery({ queryKey: ["production-products"], queryFn: () => production.products() });
  const [day, setDay] = useState(date < istToday() ? istToday() : date);
  const [priority, setPriority] = useState<"LOW" | "NORMAL" | "HIGH" | "URGENT">("NORMAL");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(initial);
  const [pick, setPick] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const options = (products.data ?? []).flatMap((p) => p.variants.map((v) => ({ id: v.id, name: p.variants.length > 1 ? `${p.name} (${v.name})` : p.name, hasRecipe: !!v.recipeId })));
  const m = useMutation({
    mutationFn: () => {
      const r = validate(productionOrderSchema, { scheduledDate: day, priority, notes: notes || undefined, items: lines.map((l) => ({ variantId: l.variantId, plannedQuantity: l.plannedQuantity, orderItemId: l.orderItemId, notes: l.notes })) });
      if (!r.ok) throw r.errors;
      return production.orders.create(r.data);
    },
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open wide title="New production order" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._ ?? errors.items} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="prd-date" label="Bake on" type="date" min={istToday()} value={day} error={errors.scheduledDate} onChange={(e) => setDay(e.target.value)} />
          <Field id="prd-priority" label="Priority">
            <select id="prd-priority" className="input" value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
              <option value="LOW">Low</option>
              <option value="NORMAL">Normal</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </select>
          </Field>
        </div>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <Field id="prd-add" label="Add product">
              <select id="prd-add" className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose…</option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.hasRecipe ? "" : " (no recipe)"}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <button
            type="button"
            className="btn-outline"
            disabled={!pick}
            onClick={() => {
              const o = options.find((x) => x.id === pick);
              if (o) setLines([...lines, { variantId: o.id, name: o.name, plannedQuantity: "" }]);
              setPick("");
            }}
          >
            Add
          </button>
        </div>
        {lines.map((l, n) => (
          <div key={`${l.variantId}-${n}`} className="flex items-end gap-2">
            <div className="flex-1 text-sm">
              {l.name}
              {l.notes ? <div className="text-xs text-stone-500">{l.notes}</div> : null}
            </div>
            <div className="w-28">
              <Field id={`prd-q-${n}`} label="Quantity" inputMode="decimal" value={l.plannedQuantity} error={errors[`items.${n}.plannedQuantity`]} onChange={(e) => setLines(lines.map((x, k) => (k === n ? { ...x, plannedQuantity: e.target.value } : x)))} />
            </div>
            <button type="button" className="btn-ghost" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((_, k) => k !== n))}>
              ✕
            </button>
          </div>
        ))}
        <Field id="prd-notes" label="Notes for the bakers" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending || lines.length === 0}>
            Create order
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CompleteForm({ order, onClose }: { order: ProductionOrder; onClose: () => void }) {
  const refresh = useRefresh();
  const [rows, setRows] = useState(order.items.map((i) => ({ itemId: i.id, name: `${i.product.name} (${i.variant.name})`, producedQuantity: qty(i.plannedQuantity), rejectedQuantity: "" })));
  const [notes, setNotes] = useState("");
  const m = useMutation({
    mutationFn: () => production.orders.complete(order.id, { notes: notes || undefined, items: rows.map((r) => ({ itemId: r.itemId, producedQuantity: r.producedQuantity || "0", rejectedQuantity: r.rejectedQuantity || "0" })) }),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  return (
    <Modal open title={`Finish ${order.productionNumber}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <FormError message={m.error ? apiErrors(m.error)._ ?? Object.values(apiErrors(m.error))[0] : undefined} />
        <p className="text-sm text-stone-600">Ingredients are taken from the stores by the recipe (oldest stock first). Good pieces go onto the shelf; rejects are booked as wastage.</p>
        {rows.map((r, n) => (
          <div key={r.itemId} className="grid grid-cols-[1fr_7rem_7rem] items-end gap-2">
            <span className="text-sm">{r.name}</span>
            <Field id={`done-${n}`} label="Good" inputMode="decimal" value={r.producedQuantity} onChange={(e) => setRows(rows.map((x, k) => (k === n ? { ...x, producedQuantity: e.target.value } : x)))} />
            <Field id={`rej-${n}`} label="Rejected" inputMode="decimal" value={r.rejectedQuantity} onChange={(e) => setRows(rows.map((x, k) => (k === n ? { ...x, rejectedQuantity: e.target.value } : x)))} />
          </div>
        ))}
        <Field id="done-notes" label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            {m.isPending ? "Saving…" : "Save and stock"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
