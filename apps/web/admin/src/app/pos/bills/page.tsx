"use client";
import {
  formatINR,
  formatPhone,
  type PosPaymentMethod,
  type PosSale,
  type PosSaleStatus,
} from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Field, FormError } from "@/components/field";
import { ReceiptModal } from "@/components/pos/receipt";
import { istTime } from "@/components/pos/report";
import {
  Empty,
  ErrorText,
  Modal,
  Pager,
  Pill,
  Skeleton,
} from "@/components/ui";
import { apiErrors, type FieldErrors } from "@/lib/form";
import { METHOD_LABEL, pos, useBootstrap } from "@/lib/pos";

const STATUS: Record<
  PosSaleStatus,
  { label: string; tone: "green" | "red" | "amber" | "stone" }
> = {
  COMPLETED: { label: "Paid", tone: "green" },
  REFUNDED: { label: "Refunded", tone: "amber" },
  CANCELLED: { label: "Cancelled", tone: "red" },
  HELD: { label: "On hold", tone: "stone" },
};
const todayIst = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

export default function BillsPage() {
  const [date, setDate] = useState(todayIst);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => (setTerm(q.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [q]);
  const list = useQuery({
    queryKey: ["pos-bills", date, term, page],
    queryFn: () =>
      pos.sales.list({
        date: term ? undefined : date,
        q: term || undefined,
        page,
        pageSize: 25,
      }),
  });
  return (
    <div className="mx-auto h-full max-w-5xl overflow-y-auto p-4">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <h1 className="mr-auto text-2xl font-bold text-choco-700">Bills</h1>
        <label className="text-sm">
          <span className="label">Day</span>
          <input
            type="date"
            className="input"
            value={date}
            max={todayIst()}
            onChange={(e) => (setDate(e.target.value), setPage(1))}
            disabled={!!term}
          />
        </label>
        <label className="text-sm">
          <span className="label">Bill number, phone or name</span>
          <input
            className="input"
            value={q}
            placeholder="BILL/… or 98765…"
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
      </div>
      <ErrorText error={list.error} />
      <div className="card overflow-x-auto">
        {list.isPending ? (
          <Skeleton />
        ) : list.data?.data.length ? (
          <>
            <table className="w-full">
              <thead className="border-b border-stone-200">
                <tr>
                  <th className="th">Bill</th>
                  <th className="th">Time</th>
                  <th className="th">Customer</th>
                  <th className="th">Paid by</th>
                  <th className="th text-right">Total</th>
                  <th className="th">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {list.data.data.map((s) => (
                  <tr
                    key={s.id}
                    className="cursor-pointer hover:bg-stone-50"
                    data-testid="bill-row"
                    onClick={() => setOpen(s.id)}
                  >
                    <td className="td font-medium">
                      <button
                        type="button"
                        className="text-left hover:underline"
                        onClick={() => setOpen(s.id)}
                      >
                        {s.billNumber ?? s.holdLabel}
                      </button>
                    </td>
                    <td className="td text-stone-600">
                      {istTime(s.completedAt ?? s.createdAt)}
                    </td>
                    <td className="td">
                      {s.customer ? (
                        s.customer.name || formatPhone(s.customer.phone)
                      ) : (
                        <span className="text-stone-400">Walk-in</span>
                      )}
                    </td>
                    <td className="td text-stone-600">
                      {[
                        ...new Set(
                          s.payments.map((p) => METHOD_LABEL[p.method]),
                        ),
                      ].join(" + ")}
                    </td>
                    <td className="td text-right tabular-nums">
                      {formatINR(s.totals.total)}
                    </td>
                    <td className="td">
                      <Pill tone={STATUS[s.status].tone}>
                        {STATUS[s.status].label}
                      </Pill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager
              page={page}
              totalPages={list.data.meta.totalPages}
              onPage={setPage}
            />
          </>
        ) : (
          <Empty>{term ? "No bills match." : "No bills on this day."}</Empty>
        )}
      </div>
      {open ? <BillDetail id={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function BillDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const boot = useBootstrap();
  const sale = useQuery({
    queryKey: ["pos-sale", id],
    queryFn: () => pos.sales.get(id),
  });
  const [action, setAction] = useState<null | "receipt" | "cancel" | "return">(
    null,
  );
  const refresh = (s: PosSale) => {
    qc.setQueryData(["pos-sale", id], s);
    void qc.invalidateQueries({ queryKey: ["pos-bills"] });
    void qc.invalidateQueries({ queryKey: ["pos-shift-report"] });
    setAction(null);
  };
  const s = sale.data;
  const myShift = !!s && boot.data?.session?.id === s.sessionId;
  return (
    <>
      <Modal
        open={action !== "receipt"}
        wide
        title={s ? (s.billNumber ?? s.holdLabel ?? "Bill") : "Bill"}
        onClose={onClose}
      >
        <ErrorText error={sale.error} />
        {!s ? (
          <Skeleton />
        ) : action === "cancel" ? (
          <CancelForm
            sale={s}
            needsPin={!boot.data?.can.cancel}
            onDone={refresh}
            onBack={() => setAction(null)}
          />
        ) : action === "return" ? (
          <ReturnForm
            sale={s}
            needsPin={!boot.data?.can.refund}
            onDone={refresh}
            onBack={() => setAction(null)}
          />
        ) : (
          <div className="space-y-4" data-testid="bill-detail">
            <p className="text-sm text-stone-600">
              {istTime(s.completedAt ?? s.createdAt)} · {s.terminal} ·{" "}
              {s.cashier}
              {s.customer
                ? ` · ${s.customer.name ?? ""} ${formatPhone(s.customer.phone)}`
                : ""}
            </p>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-stone-100">
                {s.items.map((i) => {
                  const back = s.refunds
                    .flatMap((r) => r.items)
                    .filter((r) => r.itemId === i.id)
                    .reduce((n, r) => n + r.quantity, 0);
                  return (
                    <tr key={i.id}>
                      <td className="py-1.5">
                        {i.productName}{" "}
                        <span className="text-stone-500">{i.variantName}</span>
                        {i.addons.length ? (
                          <span className="block text-xs text-stone-500">
                            + {i.addons.map((a) => a.name).join(", ")}
                          </span>
                        ) : null}
                        {back ? (
                          <span className="block text-xs text-amber-800">
                            {back} returned
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 text-right text-stone-600">
                        × {i.quantity}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">
                        {formatINR(i.lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <dl className="ml-auto max-w-xs space-y-0.5 text-sm">
              {Number(s.totals.discount) ? (
                <div className="flex justify-between">
                  <dt>Discounts</dt>
                  <dd>− {formatINR(s.totals.discount)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between text-stone-600">
                <dt>GST included</dt>
                <dd>{formatINR(s.totals.tax) || "₹0"}</dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Total</dt>
                <dd>{formatINR(s.totals.total)}</dd>
              </div>
              {s.payments.map((p, i) => (
                <div key={i} className="flex justify-between text-stone-600">
                  <dt>
                    {METHOD_LABEL[p.method]}
                    {p.reference ? ` (${p.reference})` : ""}
                  </dt>
                  <dd>{formatINR(p.amount)}</dd>
                </div>
              ))}
              {Number(s.totals.change) ? (
                <div className="flex justify-between text-stone-600">
                  <dt>Change given</dt>
                  <dd>{formatINR(s.totals.change)}</dd>
                </div>
              ) : null}
              {Number(s.totals.refunded) ? (
                <div className="flex justify-between text-amber-800">
                  <dt>Refunded</dt>
                  <dd data-testid="bill-refunded">
                    {formatINR(s.totals.refunded)}
                  </dd>
                </div>
              ) : null}
            </dl>
            {s.refunds.length ? (
              <ul className="space-y-1 rounded-lg bg-stone-50 p-3 text-sm">
                {s.refunds.map((r) => (
                  <li key={r.id}>
                    {r.creditNoteNumber ? `${r.creditNoteNumber}: ` : ""}
                    {formatINR(r.amount)} by {METHOD_LABEL[r.method ?? "OTHER"]}{" "}
                    · {r.reason}
                  </li>
                ))}
              </ul>
            ) : null}
            {s.cancelReason ? (
              <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
                Cancelled: {s.cancelReason}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {s.billNumber ? (
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setAction("receipt")}
                >
                  Reprint receipt
                </button>
              ) : null}
              {s.status === "COMPLETED" && myShift ? (
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setAction("cancel")}
                >
                  Cancel bill
                </button>
              ) : null}
              {s.status === "COMPLETED" && boot.data?.session ? (
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setAction("return")}
                >
                  Return items
                </button>
              ) : null}
            </div>
            {s.status === "COMPLETED" && !myShift ? (
              <p className="text-xs text-stone-500">
                Only bills from your open shift can be cancelled. Use a return
                for older bills.
              </p>
            ) : null}
          </div>
        )}
      </Modal>
      <ReceiptModal
        saleId={action === "receipt" ? id : null}
        reprint
        onClose={() => setAction(null)}
      />
    </>
  );
}

function PinField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  return (
    <Field
      id="approver-pin"
      label="Manager PIN"
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      error={error}
      hint="You need a manager to approve this."
    />
  );
}

function CancelForm({
  sale,
  needsPin,
  onDone,
  onBack,
}: {
  sale: PosSale;
  needsPin: boolean;
  onDone: (s: PosSale) => void;
  onBack: () => void;
}) {
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () =>
      pos.sales.cancel(sale.id, {
        reason,
        ...(pin ? { approverPin: pin } : {}),
      }),
    onSuccess: onDone,
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate();
      }}
    >
      <p className="text-sm text-stone-600">
        Cancelling voids {sale.billNumber} ({formatINR(sale.totals.total)}).
        Cash goes back out of the drawer; card and UPI payments are recorded as
        refunds to return to the customer.
      </p>
      <Field
        id="cancel-reason"
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={errors.reason}
      />
      {needsPin ? (
        <PinField value={pin} onChange={setPin} error={errors.approverPin} />
      ) : null}
      <FormError message={errors._} />
      <div className="flex gap-2">
        <button type="button" className="btn-ghost" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="btn-danger" disabled={m.isPending}>
          Cancel bill
        </button>
      </div>
    </form>
  );
}

function ReturnForm({
  sale,
  needsPin,
  onDone,
  onBack,
}: {
  sale: PosSale;
  needsPin: boolean;
  onDone: (s: PosSale) => void;
  onBack: () => void;
}) {
  const returned = (itemId: string) =>
    sale.refunds
      .flatMap((r) => r.items)
      .filter((r) => r.itemId === itemId)
      .reduce((n, r) => n + r.quantity, 0);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PosPaymentMethod>(
    sale.payments[0]?.method ?? "CASH",
  );
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const items = Object.entries(qty)
    .filter(([, n]) => n > 0)
    .map(([itemId, quantity]) => ({ itemId, quantity }));
  const m = useMutation({
    mutationFn: () =>
      pos.sales.refund(sale.id, {
        items,
        method,
        reason,
        ...(pin ? { approverPin: pin } : {}),
      }),
    onSuccess: (r) => onDone(r.sale),
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!items.length)
          return setErrors({ _: "Choose what is being returned" });
        m.mutate();
      }}
    >
      <p className="text-sm text-stone-600">
        Choose what the customer is returning. The refund is those items&apos;
        share of what was paid, after discounts, and a credit note is issued.
      </p>
      <ul className="divide-y divide-stone-100">
        {sale.items.map((i) => {
          const left = i.quantity - returned(i.id);
          return (
            <li key={i.id} className="flex items-center gap-2 py-2 text-sm">
              <span className="flex-1">
                {i.productName}{" "}
                <span className="text-stone-500">{i.variantName}</span>
                <span className="block text-xs text-stone-500">
                  {left} of {i.quantity} can be returned
                </span>
              </span>
              <label className="sr-only" htmlFor={`ret-${i.id}`}>
                Return quantity for {i.productName}
              </label>
              <input
                id={`ret-${i.id}`}
                type="number"
                min={0}
                max={left}
                disabled={!left}
                className="input w-20"
                value={qty[i.id] ?? 0}
                onChange={(e) =>
                  setQty({
                    ...qty,
                    [i.id]: Math.max(
                      0,
                      Math.min(left, Number(e.target.value) || 0),
                    ),
                  })
                }
              />
            </li>
          );
        })}
      </ul>
      <fieldset>
        <legend className="label">Refund by</legend>
        <div className="flex flex-wrap gap-1">
          {(["CASH", "UPI", "CARD", "OTHER"] as const).map((x) => (
            <button
              key={x}
              type="button"
              aria-pressed={method === x}
              className={method === x ? "btn-primary" : "btn-outline"}
              onClick={() => setMethod(x)}
            >
              {METHOD_LABEL[x]}
            </button>
          ))}
        </div>
      </fieldset>
      <Field
        id="return-reason"
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={errors.reason}
      />
      {needsPin ? (
        <PinField value={pin} onChange={setPin} error={errors.approverPin} />
      ) : null}
      <FormError message={errors._ ?? errors.items ?? errors.method} />
      <div className="flex gap-2">
        <button type="button" className="btn-ghost" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="btn-primary" disabled={m.isPending}>
          Refund and issue credit note
        </button>
      </div>
    </form>
  );
}
