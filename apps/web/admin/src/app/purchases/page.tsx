"use client";
import { formatDateTime, formatDay, formatINR, type PurchaseOrder, type PurchaseOrderStatus } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { goodsReceiptSchema, purchaseOrderSchema } from "@erp/validation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { ItemPicker } from "@/components/ops/item-picker";
import { PurchasingTabs } from "@/components/ops/purchasing-tabs";
import { SupplierSelect } from "@/components/ops/supplier-select";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { purchases, qty } from "@/lib/ops";

const STATUS: Record<PurchaseOrderStatus, { label: string; tone: "stone" | "amber" | "green" | "red" | "brand" }> = {
  DRAFT: { label: "Draft", tone: "stone" },
  SENT: { label: "Ordered", tone: "brand" },
  PARTIALLY_RECEIVED: { label: "Part received", tone: "amber" },
  RECEIVED: { label: "Received", tone: "green" },
  CANCELLED: { label: "Cancelled", tone: "red" },
};

export default function PurchaseOrdersPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ["purchase-orders", { status, page }],
    queryFn: () => purchases.orders.list({ status: status || undefined, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
    enabled: can(PERMISSIONS.PURCHASES_VIEW),
  });
  if (!can(PERMISSIONS.PURCHASES_VIEW)) return <NoAccess />;
  return (
    <>
      <PageHeader title="Purchasing" sub="Order from suppliers, receive goods into stock and track what you owe">
        {can(PERMISSIONS.PURCHASES_MANAGE) ? (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            New purchase order
          </button>
        ) : null}
      </PageHeader>
      <PurchasingTabs />
      <div className="mb-4 flex gap-2">
        <select className="input w-auto" aria-label="Status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
          <option value="">All orders</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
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
                <th className="th">PO</th>
                <th className="th">Supplier</th>
                <th className="th">Ordered</th>
                <th className="th">Expected</th>
                <th className="th text-right">Total</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((o) => (
                <tr key={o.id} className="border-t border-stone-100" data-testid="po-row">
                  <td className="td">
                    <button type="button" className="font-mono font-medium text-brand-700 hover:underline" onClick={() => setOpenId(o.id)}>
                      {o.poNumber}
                    </button>
                  </td>
                  <td className="td">{o.supplier.name}</td>
                  <td className="td text-xs">{formatDay(o.orderDate)}</td>
                  <td className="td text-xs">{o.expectedDate ? formatDay(o.expectedDate) : "—"}</td>
                  <td className="td text-right tabular-nums">{formatINR(o.total)}</td>
                  <td className="td">
                    <Pill tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>No purchase orders yet.</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}
      {creating ? <NewOrder onClose={() => setCreating(false)} onCreated={(id) => (setCreating(false), setOpenId(id))} /> : null}
      {openId ? <OrderDetail id={openId} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}

function NewOrder({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [supplierId, setSupplier] = useState("");
  const [expectedDate, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Array<{ id: string; name: string; unitLabel: string; quantity: string; unitPrice: string; taxRate: string }>>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const total = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 + (Number(l.taxRate) || 0) / 100), 0);
  const m = useMutation({
    mutationFn: () => {
      const r = validate(purchaseOrderSchema, { supplierId, expectedDate: expectedDate || undefined, notes: notes || undefined, items: lines.map((l) => ({ inventoryItemId: l.id, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: Number(l.taxRate) || 0 })) });
      if (!r.ok) throw r.errors;
      return purchases.orders.create(r.data);
    },
    onSuccess: (o) => {
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      onCreated(o.id);
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (id: string, patch: Partial<(typeof lines)[number]>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  return (
    <Modal open wide title="New purchase order" onClose={onClose}>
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
          <SupplierSelect id="po-supplier" value={supplierId} onChange={setSupplier} error={errors.supplierId} />
          <Field id="po-expected" label="Expected on" type="date" value={expectedDate} error={errors.expectedDate} onChange={(e) => setExpected(e.target.value)} />
        </div>
        <ItemPicker label="Add item" kinds={["RAW_MATERIAL", "PACKAGING", "FINISHED_PRODUCT"]} exclude={lines.map((l) => l.id)} onPick={(i) => setLines([...lines, { id: i.id, name: i.name, unitLabel: i.unitLabel, quantity: i.reorderQuantity ? qty(i.reorderQuantity) : "", unitPrice: i.lastPurchasePrice ? String(Number(i.lastPurchasePrice)) : "", taxRate: "0" }])} />
        {lines.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Item</th>
                <th className="th w-28">Qty</th>
                <th className="th w-32">Price / unit (₹)</th>
                <th className="th w-24">GST %</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, n) => (
                <tr key={l.id}>
                  <td className="td">{l.name}</td>
                  <td className="td">
                    <input className={`input ${errors[`items.${n}.quantity`] ? "border-red-500" : ""}`} aria-label={`${l.name} quantity (${l.unitLabel})`} inputMode="decimal" value={l.quantity} onChange={(e) => set(l.id, { quantity: e.target.value })} />
                  </td>
                  <td className="td">
                    <input className={`input ${errors[`items.${n}.unitPrice`] ? "border-red-500" : ""}`} aria-label={`${l.name} price`} inputMode="decimal" value={l.unitPrice} onChange={(e) => set(l.id, { unitPrice: e.target.value })} />
                  </td>
                  <td className="td">
                    <select className="input" aria-label={`${l.name} GST`} value={l.taxRate} onChange={(e) => set(l.id, { taxRate: e.target.value })}>
                      {["0", "5", "12", "18", "28"].map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="td">
                    <button type="button" className="btn-ghost" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <p className="text-right text-sm">
          Estimated total <strong className="tabular-nums">{formatINR(total)}</strong>
        </p>
        <Field id="po-notes" label="Notes for the supplier" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Save draft
          </button>
        </div>
      </form>
    </Modal>
  );
}

function OrderDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [receiving, setReceiving] = useState(false);
  const q = useQuery({ queryKey: ["purchase-order", id], queryFn: () => purchases.orders.get(id) });
  const act = useMutation({
    mutationFn: (a: "send" | "cancel") => purchases.orders[a](id),
    onSuccess: (o) => {
      qc.setQueryData(["purchase-order", id], o);
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
    },
  });
  const o = q.data;
  const manage = can(PERMISSIONS.PURCHASES_MANAGE);
  return (
    <Modal open wide title={o ? `${o.poNumber} · ${o.supplier.name}` : "Purchase order"} onClose={onClose}>
      <ErrorText error={q.error ?? act.error} />
      {!o ? (
        <Skeleton />
      ) : receiving ? (
        <ReceiveGoods order={o} onDone={() => setReceiving(false)} />
      ) : (
        <div className="space-y-4" data-testid="po-detail">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Pill tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Pill>
            <span className="text-stone-500">Ordered {formatDay(o.orderDate)}</span>
            {o.expectedDate ? <span className="text-stone-500">· expected {formatDay(o.expectedDate)}</span> : null}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Item</th>
                <th className="th text-right">Ordered</th>
                <th className="th text-right">Received</th>
                <th className="th text-right">Price</th>
                <th className="th text-right">Line total</th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((i) => (
                <tr key={i.id} className="border-t border-stone-100">
                  <td className="td">{i.name}</td>
                  <td className="td text-right tabular-nums">{qty(i.quantity, i.unitLabel)}</td>
                  <td className="td text-right tabular-nums">{qty(i.receivedQuantity)}</td>
                  <td className="td text-right tabular-nums">
                    {formatINR(i.unitPrice)}
                    {i.taxRate ? <span className="text-xs text-stone-500"> +{i.taxRate}%</span> : null}
                  </td>
                  <td className="td text-right tabular-nums">{formatINR(i.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-right text-sm">
            Subtotal {formatINR(o.subtotal)} · GST {formatINR(o.taxTotal)} · <strong>Total {formatINR(o.total)}</strong>
          </p>
          {o.receipts.length ? <p className="text-sm text-stone-600">Deliveries: {o.receipts.map((r) => `${r.grnNumber} (${formatDateTime(r.receivedAt)})`).join(", ")}</p> : null}
          {manage ? (
            <div className="flex flex-wrap justify-end gap-2">
              {o.status === "DRAFT" || o.status === "SENT" ? (
                <button type="button" className="btn-ghost" disabled={act.isPending} onClick={() => act.mutate("cancel")}>
                  Cancel order
                </button>
              ) : null}
              {o.status === "DRAFT" ? (
                <button type="button" className="btn-primary" disabled={act.isPending} onClick={() => act.mutate("send")}>
                  Mark as ordered
                </button>
              ) : null}
              {o.status === "SENT" || o.status === "PARTIALLY_RECEIVED" ? (
                <button type="button" className="btn-primary" onClick={() => setReceiving(true)}>
                  Receive goods
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

function ReceiveGoods({ order, onDone }: { order: PurchaseOrder; onDone: () => void }) {
  const qc = useQueryClient();
  const open = order.items.filter((i) => Number(i.receivedQuantity) < Number(i.quantity));
  const [lines, setLines] = useState(open.map((i) => ({ id: i.inventoryItemId, name: i.name, unitLabel: i.unitLabel, quantity: qty(Number(i.quantity) - Number(i.receivedQuantity)), rejectedQuantity: "", unitCost: String(Number(i.unitPrice)), expiresAt: "", batchNumber: "" })));
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => {
      const r = validate(goodsReceiptSchema, {
        supplierId: order.supplier.id,
        purchaseOrderId: order.id,
        notes: notes || undefined,
        items: lines.filter((l) => Number(l.quantity) > 0).map((l) => ({ inventoryItemId: l.id, quantity: l.quantity, rejectedQuantity: l.rejectedQuantity || "0", unitCost: l.unitCost, expiresAt: l.expiresAt || undefined, batchNumber: l.batchNumber || undefined })),
      });
      if (!r.ok) throw r.errors;
      return purchases.receipts.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["purchase-order", order.id] });
      void qc.invalidateQueries({ queryKey: ["purchase-orders"] });
      void qc.invalidateQueries({ queryKey: ["goods-receipts"] });
      void qc.invalidateQueries({ queryKey: ["stock"] });
      onDone();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (id: string, patch: Partial<(typeof lines)[number]>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        m.mutate();
      }}
    >
      <h3 className="font-semibold">Receive goods</h3>
      <FormError message={errors._ ?? errors.items} />
      <p className="text-sm text-stone-600">Enter what came in today. Rejected goods (damaged, short-dated) are not added to stock.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Item</th>
              <th className="th w-24">Delivered</th>
              <th className="th w-24">Rejected</th>
              <th className="th w-28">Cost / unit</th>
              <th className="th w-36">Use by</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, n) => (
              <tr key={l.id}>
                <td className="td">
                  {l.name} <span className="text-xs text-stone-500">({l.unitLabel})</span>
                  {errors[`items.${n}.quantity`] ? <p className="text-xs text-red-700">{errors[`items.${n}.quantity`]}</p> : null}
                </td>
                <td className="td">
                  <input className="input" aria-label={`${l.name} delivered`} inputMode="decimal" value={l.quantity} onChange={(e) => set(l.id, { quantity: e.target.value })} />
                </td>
                <td className="td">
                  <input className="input" aria-label={`${l.name} rejected`} inputMode="decimal" value={l.rejectedQuantity} onChange={(e) => set(l.id, { rejectedQuantity: e.target.value })} />
                </td>
                <td className="td">
                  <input className="input" aria-label={`${l.name} cost`} inputMode="decimal" value={l.unitCost} onChange={(e) => set(l.id, { unitCost: e.target.value })} />
                </td>
                <td className="td">
                  <input className="input" aria-label={`${l.name} use by`} type="date" value={l.expiresAt} onChange={(e) => set(l.id, { expiresAt: e.target.value })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Field id="grn-notes" label="Notes (driver, challan number…)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onDone}>
          Back
        </button>
        <button type="submit" className="btn-primary" disabled={m.isPending}>
          {m.isPending ? "Saving…" : "Add to stock"}
        </button>
      </div>
    </form>
  );
}
