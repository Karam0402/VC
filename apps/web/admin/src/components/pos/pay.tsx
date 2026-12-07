"use client";
import {
  formatINR,
  newIdempotencyKey,
  type PosPaymentMethod,
  type PosSale,
} from "@erp/api-client";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrors, type FieldErrors } from "@/lib/form";
import {
  cartBody,
  fromPaise,
  METHOD_LABEL,
  pos,
  toPaise,
  type Cart,
} from "@/lib/pos";
import { FormError } from "../field";
import { Modal } from "../ui";

interface Tender {
  method: PosPaymentMethod;
  amount: string;
  reference: string;
}
const METHODS: PosPaymentMethod[] = ["CASH", "UPI", "CARD", "OTHER"];

/** Quick cash notes: exact, then the next round amounts a customer is likely to hand over. */
function cashSuggestions(duePaise: number): number[] {
  const out = new Set<number>([duePaise]);
  for (const step of [5000, 10000, 50000, 200000])
    out.add(Math.ceil(duePaise / step) * step);
  return [...out]
    .filter((v) => v >= duePaise)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

/** Take payment: one or more tenders. Cash may exceed what's left (change is shown); card and UPI may not. */
export function PayModal({
  cart,
  sessionId,
  total,
  onClose,
  onPaid,
}: {
  cart: Cart;
  sessionId: string;
  total: string;
  onClose: () => void;
  onPaid: (sale: PosSale) => void;
}) {
  // One key per payment attempt: a double tap or a retry after a dropped connection never bills twice.
  const [key] = useState(newIdempotencyKey);
  const due = toPaise(total);
  const [tenders, setTenders] = useState<Tender[]>([
    { method: "CASH", amount: "", reference: "" },
  ]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const paid = tenders.reduce((s, t) => s + toPaise(t.amount), 0);
  const nonCash = tenders
    .filter((t) => t.method !== "CASH")
    .reduce((s, t) => s + toPaise(t.amount), 0);
  const left = Math.max(0, due - paid);
  const change = Math.max(0, paid - due);
  const tooMuchCard = nonCash > due;

  const m = useMutation({
    mutationFn: () =>
      pos.sales.create(
        {
          ...cartBody(cart),
          sessionId,
          ...(cart.heldId ? { resumeHeldId: cart.heldId } : {}),
          payments: tenders
            .filter((t) => toPaise(t.amount) > 0)
            .map((t) => ({
              method: t.method,
              amount: fromPaise(toPaise(t.amount)),
              ...(t.reference.trim() ? { reference: t.reference.trim() } : {}),
            })),
        },
        key,
      ),
    onSuccess: onPaid,
    onError: (e) => setErrors(apiErrors(e)),
  });

  const set = (i: number, patch: Partial<Tender>) =>
    setTenders(tenders.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const last = tenders.length - 1;

  return (
    <Modal
      open
      title={`Take payment · ${formatINR(total)}`}
      onClose={m.isPending ? () => undefined : onClose}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (left > 0 || tooMuchCard) return;
          m.mutate();
        }}
      >
        {tenders.map((t, i) => (
          <fieldset
            key={i}
            className="space-y-2 rounded-lg border border-stone-200 p-3"
            data-testid="tender"
          >
            <legend className="px-1 text-xs font-semibold text-stone-500 uppercase">
              Payment {tenders.length > 1 ? i + 1 : ""}
            </legend>
            <div
              className="flex flex-wrap gap-1"
              role="radiogroup"
              aria-label="Payment method"
            >
              {METHODS.map((mth) => (
                <button
                  key={mth}
                  type="button"
                  role="radio"
                  aria-checked={t.method === mth}
                  className={t.method === mth ? "btn-primary" : "btn-outline"}
                  onClick={() => set(i, { method: mth })}
                >
                  {METHOD_LABEL[mth]}
                </button>
              ))}
              {tenders.length > 1 ? (
                <button
                  type="button"
                  className="btn-ghost ml-auto"
                  onClick={() => setTenders(tenders.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <div className="flex gap-2">
              <label className="flex-1">
                <span className="label">Amount (₹)</span>
                <input
                  className="input text-lg tabular-nums"
                  inputMode="decimal"
                  autoFocus={i === last}
                  value={t.amount}
                  placeholder={fromPaise(
                    i === last ? left + toPaise(t.amount) : 0,
                  )}
                  onChange={(e) =>
                    set(i, { amount: e.target.value.replace(/[^\d.]/g, "") })
                  }
                  aria-label={`Amount for payment ${i + 1}`}
                />
              </label>
              {t.method !== "CASH" ? (
                <label className="flex-1">
                  <span className="label">
                    {t.method === "UPI"
                      ? "UPI reference"
                      : t.method === "CARD"
                        ? "Approval code / last 4"
                        : "Reference"}
                  </span>
                  <input
                    className="input"
                    value={t.reference}
                    maxLength={60}
                    onChange={(e) => set(i, { reference: e.target.value })}
                  />
                </label>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1">
              {(t.method === "CASH"
                ? cashSuggestions(left + toPaise(t.amount))
                : [left + toPaise(t.amount)]
              ).map((v) => (
                <button
                  key={v}
                  type="button"
                  className="btn-outline px-2.5 py-1"
                  onClick={() => set(i, { amount: fromPaise(v) })}
                >
                  {v === left + toPaise(t.amount) ? "Exact " : ""}
                  {formatINR(fromPaise(v))}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
        {left > 0 && tenders.length < 5 ? (
          <button
            type="button"
            className="btn-ghost"
            onClick={() =>
              setTenders([
                ...tenders,
                { method: "UPI", amount: "", reference: "" },
              ])
            }
          >
            + Split with another payment
          </button>
        ) : null}

        <dl className="grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-3 text-center">
          <div>
            <dt className="text-xs text-stone-500">To pay</dt>
            <dd className="font-semibold tabular-nums">{formatINR(total)}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone-500">Still due</dt>
            <dd
              className={`font-semibold tabular-nums ${left ? "text-red-700" : ""}`}
              data-testid="pay-left"
            >
              {formatINR(fromPaise(left)) || "₹0"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-stone-500">Change</dt>
            <dd
              className="text-lg font-bold text-green-800 tabular-nums"
              data-testid="pay-change"
            >
              {formatINR(fromPaise(change)) || "₹0"}
            </dd>
          </div>
        </dl>
        {tooMuchCard ? (
          <p role="alert" className="text-sm text-red-700">
            Card, UPI and other payments can&apos;t be more than the bill. Only
            cash can have change.
          </p>
        ) : null}
        <FormError message={errors._ ?? Object.values(errors)[0]} />
        <button
          type="submit"
          className="btn-primary w-full py-3 text-base"
          disabled={left > 0 || tooMuchCard || m.isPending}
        >
          {m.isPending
            ? "Saving…"
            : left > 0
              ? `${formatINR(fromPaise(left))} still to pay`
              : "Complete bill"}
        </button>
      </form>
    </Modal>
  );
}
