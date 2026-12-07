"use client";
import { formatDay, formatINR, type PurchaseInvoice } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { purchaseInvoiceSchema } from "@erp/validation";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { PurchasingTabs } from "@/components/ops/purchasing-tabs";
import { PayForm } from "@/components/ops/pay-supplier";
import { SupplierSelect } from "@/components/ops/supplier-select";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pager, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { istToday, purchases } from "@/lib/ops";

const STATUS: Record<PurchaseInvoice["status"], { label: string; tone: "stone" | "amber" | "green" | "red" }> = {
  UNPAID: { label: "Unpaid", tone: "amber" },
  PARTIALLY_PAID: { label: "Part paid", tone: "amber" },
  PAID: { label: "Paid", tone: "green" },
  CANCELLED: { label: "Cancelled", tone: "stone" },
};

export default function BillsPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState("OPEN");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<{ supplierId: string; invoice?: PurchaseInvoice } | null>(null);
  const list = useQuery({
    queryKey: ["purchase-invoices", { status, page }],
    queryFn: () => purchases.invoices.list({ status: status || undefined, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
    enabled: can(PERMISSIONS.PURCHASES_VIEW),
  });
  if (!can(PERMISSIONS.PURCHASES_VIEW)) return <NoAccess />;
  return (
    <>
      <PageHeader title="Purchasing" sub="Order from suppliers, receive goods into stock and track what you owe">
        {can(PERMISSIONS.SUPPLIER_PAYMENTS) ? (
          <button type="button" className="btn-outline" onClick={() => setPaying({ supplierId: "" })}>
            Record payment
          </button>
        ) : null}
        {can(PERMISSIONS.PURCHASES_MANAGE) ? (
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
            Add supplier bill
          </button>
        ) : null}
      </PageHeader>
      <PurchasingTabs />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="input w-auto" aria-label="Status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
          <option value="OPEN">To pay</option>
          <option value="PAID">Paid</option>
          <option value="">All bills</option>
        </select>
        {list.data ? (
          <p className="text-sm" data-testid="outstanding">
            Total owed to suppliers: <strong className="tabular-nums">{formatINR(list.data.meta.outstanding)}</strong>
          </p>
        ) : null}
      </div>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Bill</th>
                <th className="th">Supplier</th>
                <th className="th">Due</th>
                <th className="th text-right">Total</th>
                <th className="th text-right">Still to pay</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((b) => (
                <tr key={b.id} className="border-t border-stone-100" data-testid="bill-row">
                  <td className="td">
                    <span className="font-medium">{b.invoiceNumber}</span>
                    <div className="text-xs text-stone-500">
                      {formatDay(b.invoiceDate)}
                      {b.goodsReceipt ? ` · ${b.goodsReceipt.grnNumber}` : ""}
                    </div>
                  </td>
                  <td className="td">{b.supplier.name}</td>
                  <td className="td text-xs">
                    {b.dueDate ? formatDay(b.dueDate) : "—"} {b.overdue ? <Pill tone="red">Overdue</Pill> : null}
                  </td>
                  <td className="td text-right tabular-nums">{formatINR(b.total)}</td>
                  <td className="td text-right tabular-nums">
                    {formatINR(b.due)} <Pill tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Pill>
                  </td>
                  <td className="td text-right">
                    {Number(b.due) > 0 && can(PERMISSIONS.SUPPLIER_PAYMENTS) ? (
                      <button type="button" className="btn-outline" onClick={() => setPaying({ supplierId: b.supplier.id, invoice: b })}>
                        Pay
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>{status === "OPEN" ? "Nothing to pay. All supplier bills are settled." : "No bills yet."}</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}
      {adding ? <AddBill onClose={() => setAdding(false)} /> : null}
      {paying ? <PayForm supplierId={paying.supplierId} invoice={paying.invoice} onClose={() => setPaying(null)} /> : null}
    </>
  );
}

function AddBill({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ supplierId: "", goodsReceiptId: "", invoiceNumber: "", invoiceDate: istToday(), dueDate: "", taxableAmount: "", taxAmount: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const receipts = useQuery({ queryKey: ["goods-receipts", d.supplierId], queryFn: () => purchases.receipts.list({ supplierId: d.supplierId, pageSize: 50 }), enabled: !!d.supplierId });
  const unbilled = (receipts.data?.data ?? []).filter((g) => g.invoices.length === 0);
  const m = useMutation({
    mutationFn: () => {
      const r = validate(purchaseInvoiceSchema, { supplierId: d.supplierId, goodsReceiptId: d.goodsReceiptId || undefined, invoiceNumber: d.invoiceNumber, invoiceDate: d.invoiceDate, dueDate: d.dueDate || undefined, taxableAmount: d.taxableAmount, taxAmount: d.taxAmount || "0" });
      if (!r.ok) throw r.errors;
      return purchases.invoices.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["purchase-invoices"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  return (
    <Modal open title="Add supplier bill" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._} />
        <SupplierSelect id="bill-supplier" value={d.supplierId} onChange={(v) => set({ supplierId: v, goodsReceiptId: "" })} error={errors.supplierId} />
        {unbilled.length ? (
          <Field id="bill-grn" label="For delivery" hint="Picking the delivery fills in its value">
            <select
              id="bill-grn"
              className="input"
              value={d.goodsReceiptId}
              onChange={(e) => {
                const g = unbilled.find((x) => x.id === e.target.value);
                set({ goodsReceiptId: e.target.value, ...(g ? { taxableAmount: g.value } : {}) });
              }}
            >
              <option value="">Not linked to a delivery</option>
              {unbilled.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.grnNumber} · {formatINR(g.value)}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field id="bill-no" label="Supplier's bill number" value={d.invoiceNumber} error={errors.invoiceNumber} onChange={(e) => set({ invoiceNumber: e.target.value })} />
          <Field id="bill-date" label="Bill date" type="date" value={d.invoiceDate} error={errors.invoiceDate} onChange={(e) => set({ invoiceDate: e.target.value })} />
          <Field id="bill-taxable" label="Amount before GST (₹)" inputMode="decimal" value={d.taxableAmount} error={errors.taxableAmount} onChange={(e) => set({ taxableAmount: e.target.value })} />
          <Field id="bill-tax" label="GST (₹)" inputMode="decimal" value={d.taxAmount} error={errors.taxAmount} onChange={(e) => set({ taxAmount: e.target.value })} />
        </div>
        <Field id="bill-due" label="Due date" type="date" value={d.dueDate} error={errors.dueDate} onChange={(e) => set({ dueDate: e.target.value })} hint="Left empty, the supplier's payment terms decide it" />
        <p className="text-right text-sm">
          Bill total <strong className="tabular-nums">{formatINR((Number(d.taxableAmount) || 0) + (Number(d.taxAmount) || 0))}</strong>
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Save bill
          </button>
        </div>
      </form>
    </Modal>
  );
}
