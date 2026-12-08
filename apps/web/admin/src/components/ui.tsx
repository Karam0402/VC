"use client";
import { ApiError, type OrderStatus, orderStatusLabel, type FulfillmentType } from "@erp/api-client";
import { orderStatusColor } from "@erp/ui";
import { useEffect, useRef, type ReactNode } from "react";

export function PageHeader({ title, children, sub }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-stone-900">{title}</h1>
        {sub ? <p className="mt-1 text-sm text-stone-600">{sub}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "Something went wrong. Check your connection and try again.";
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
      {errorMessage(error)}
    </p>
  );
}

/** Status with a coloured dot and words: colour never carries the meaning alone. */
export function StatusBadge({ status, fulfillment }: { status: OrderStatus; fulfillment?: FulfillmentType }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2 py-0.5 text-xs font-medium whitespace-nowrap text-stone-800" data-testid="order-status">
      <span aria-hidden className="size-2 rounded-full" style={{ background: orderStatusColor[status] }} />
      {orderStatusLabel(status, fulfillment)}
    </span>
  );
}

export function Pill({ children, tone = "stone" }: { children: ReactNode; tone?: "stone" | "green" | "red" | "amber" | "brand" }) {
  const t = { stone: "bg-stone-100 text-stone-700", green: "bg-green-50 text-green-800", red: "bg-red-50 text-red-800", amber: "bg-amber-50 text-amber-900", brand: "bg-brand-50 text-brand-700" }[tone];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${t}`}>{children}</span>;
}

export function Pager({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-2 p-3 text-sm">
      <span className="text-stone-500">
        Page {page} of {totalPages}
      </span>
      <button type="button" className="btn-outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <button type="button" className="btn-outline" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </div>
  );
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} className={`m-auto w-[calc(100%-2rem)] rounded-2xl border border-stone-200 p-0 shadow-2xl backdrop:bg-ink-900/50 backdrop:backdrop-blur-[2px] ${wide ? "max-w-3xl" : "max-w-lg"}`}>
      {open ? (
        <div>
          <div className="flex items-center justify-between border-b border-stone-200 px-6 py-4">
            <h2 className="text-base font-semibold text-stone-900">{title}</h2>
            <button type="button" className="btn-ghost px-2" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </div>
          <div className="max-h-[75dvh] overflow-y-auto p-6">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="relative h-5 w-9 rounded-full bg-stone-300 transition peer-checked:bg-brand-500 peer-disabled:opacity-50 after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-4" />
      {label}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="p-8 text-center text-sm text-stone-500">{children}</p>;
}

export function Skeleton({ h = "h-40" }: { h?: string }) {
  return <div className={`${h} animate-pulse rounded-xl bg-stone-200/60`} aria-busy="true" />;
}
