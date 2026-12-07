"use client";
import { useQuery } from "@tanstack/react-query";
import { Field } from "@/components/field";
import { purchases } from "@/lib/ops";

export function SupplierSelect({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error?: string }) {
  const suppliers = useQuery({ queryKey: ["suppliers", ""], queryFn: () => purchases.suppliers.list() });
  return (
    <Field id={id} label="Supplier" error={error}>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a supplier</option>
        {(suppliers.data ?? []).map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </Field>
  );
}
