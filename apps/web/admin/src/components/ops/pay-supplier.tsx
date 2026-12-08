"use client";
import type { PurchaseInvoice } from "@erp/api-client";
import { supplierPaymentSchema } from "@erp/validation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Field, FormError } from "@/components/field";
import { SupplierSelect } from "@/components/ops/supplier-select";
import { Modal } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { istToday, purchases } from "@/lib/ops";

export function PayForm({ supplierId: initial, invoice, onClose }: { supplierId: string; invoice?: PurchaseInvoice; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ supplierId: initial, amount: invoice ? invoice.due : "", method: "NET_BANKING" as "CASH" | "UPI" | "NET_BANKING" | "CARD" | "OTHER", reference: "", paidAt: istToday(), notes: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => {
      const r = validate(supplierPaymentSchema, { supplierId: d.supplierId, amount: d.amount, method: d.method, reference: d.reference || undefined, paidAt: d.paidAt, notes: d.notes || undefined, ...(invoice ? { allocations: [{ invoiceId: invoice.id, amount: d.amount }] } : {}) });
      if (!r.ok) throw r.errors;
      return purchases.payments.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["purchase-invoices"] });
      void qc.invalidateQueries({ queryKey: ["suppliers"] });
      void qc.invalidateQueries({ queryKey: ["supplier"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (p: Partial<typeof d>) => setD({ ...d, ...p });
  return (
    <Modal open title={invoice ? `Pay ${invoice.supplier.name}: bill ${invoice.invoiceNumber}` : "Record a supplier payment"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._ ?? errors["allocations.0.amount"]} />
        {invoice ? null : <SupplierSelect id="pay-supplier" value={d.supplierId} onChange={(v) => set({ supplierId: v })} error={errors.supplierId} />}
        <div className="grid grid-cols-2 gap-3">
          <Field id="pay-amount" label="Amount (₹)" inputMode="decimal" value={d.amount} error={errors.amount} onChange={(e) => set({ amount: e.target.value })} />
          <Field id="pay-date" label="Paid on" type="date" value={d.paidAt} error={errors.paidAt} onChange={(e) => set({ paidAt: e.target.value })} />
          <Field id="pay-method" label="How" error={errors.method}>
            <select id="pay-method" className="input" value={d.method} onChange={(e) => set({ method: e.target.value as typeof d.method })}>
              <option value="NET_BANKING">Bank transfer (NEFT/RTGS/IMPS)</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
              <option value="OTHER">Cheque / other</option>
            </select>
          </Field>
          <Field id="pay-ref" label="Reference (UTR, cheque no.)" value={d.reference} error={errors.reference} onChange={(e) => set({ reference: e.target.value })} />
        </div>
        {invoice ? null : <p className="text-xs text-stone-500">The payment settles this supplier&apos;s oldest unpaid bills first.</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Save payment
          </button>
        </div>
      </form>
    </Modal>
  );
}
