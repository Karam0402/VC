"use client";
import { formatPhone, type PosCustomer } from "@erp/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiErrors, type FieldErrors } from "@/lib/form";
import { pos } from "@/lib/pos";
import { FormError } from "../field";

/** Find a customer by phone or name, or add a walk-in by phone so they collect points. */
export function CustomerPicker({
  value,
  onChange,
}: {
  value: PosCustomer | null;
  onChange: (c: PosCustomer | null) => void;
}) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const found = useQuery({
    queryKey: ["pos-customers", term],
    queryFn: () => pos.customers.find(term),
    enabled: term.length >= 3,
  });
  const digits = q.replace(/\D/g, "");
  const add = useMutation({
    mutationFn: () =>
      pos.customers.create({
        phone: `+91${digits.slice(-10)}`,
        fullName: name.trim(),
      }),
    onSuccess: (c) => {
      onChange(c);
      setQ("");
      setName("");
      setAdding(false);
    },
    onError: (e) => setErrors(apiErrors(e)),
  });

  if (value)
    return (
      <div
        className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm"
        data-testid="pos-customer"
      >
        <span className="font-medium">{value.fullName || "Customer"}</span>
        <span className="text-stone-600">{formatPhone(value.phone)}</span>
        <span className="text-stone-600">· {value.loyaltyBalance} points</span>
        <button
          type="button"
          className="ml-auto text-sm font-semibold text-brand-700"
          onClick={() => onChange(null)}
        >
          Remove
        </button>
      </div>
    );

  return (
    <div className="relative">
      <label htmlFor="cust-q" className="sr-only">
        Customer phone or name
      </label>
      <input
        id="cust-q"
        className="input"
        placeholder="Customer phone or name (optional)"
        value={q}
        autoComplete="off"
        onChange={(e) => setQ(e.target.value)}
      />
      {term.length >= 3 && q.trim() ? (
        <div className="absolute inset-x-0 top-full z-10 mt-1 rounded-lg border border-stone-200 bg-white p-1 shadow-lg">
          {found.data?.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={c.status === "BLOCKED"}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-stone-100 disabled:opacity-50"
              onClick={() => (onChange(c), setQ(""))}
            >
              <span className="font-medium">{c.fullName || "No name"}</span>
              <span className="text-stone-500">{formatPhone(c.phone)}</span>
              <span className="ml-auto text-xs text-stone-500">
                {c.status === "BLOCKED" ? "Blocked" : `${c.loyaltyBalance} pts`}
              </span>
            </button>
          ))}
          {found.data && !found.data.length && !adding ? (
            <p className="px-2 py-1.5 text-sm text-stone-500">
              No customer found.
            </p>
          ) : null}
          {digits.length >= 10 && !adding ? (
            <button
              type="button"
              className="w-full rounded px-2 py-1.5 text-left text-sm font-semibold text-brand-700 hover:bg-stone-100"
              onClick={() => setAdding(true)}
            >
              + Add {formatPhone(`+91${digits.slice(-10)}`)} as a new customer
            </button>
          ) : null}
          {adding ? (
            <form
              className="space-y-2 p-2"
              onSubmit={(e) => {
                e.preventDefault();
                add.mutate();
              }}
            >
              <label htmlFor="cust-name" className="label">
                Customer name
              </label>
              <input
                id="cust-name"
                className="input"
                value={name}
                required
                minLength={2}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
              <FormError
                message={errors._ ?? errors.phone ?? errors.fullName}
              />
              <button
                type="submit"
                className="btn-primary"
                disabled={add.isPending}
              >
                Add customer
              </button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
