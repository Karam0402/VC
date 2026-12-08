"use client";
import { formatINR, type CakeOption, type CakeOptionType } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { cakeOptionSchema, updateCakeOptionSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { ImageInput } from "@/components/image-input";
import { NoAccess } from "@/components/shell";
import { ErrorText, Modal, PageHeader, Skeleton, Toggle } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

const TYPES: Array<{ type: CakeOptionType; label: string; help: string }> = [
  { type: "WEIGHT", label: "Weights", help: "Sizes the customer can pick. The cake price is weight × the flavour's price per kg." },
  { type: "FLAVOUR", label: "Flavours", help: "Each flavour sets the price per kg." },
  { type: "EGG_PREFERENCE", label: "Egg / eggless", help: "Extra charge for eggless, if any." },
  { type: "SHAPE", label: "Shapes", help: "Extra charge per shape." },
  { type: "DESIGN", label: "Designs", help: "Decoration styles with an extra charge." },
];

interface Draft {
  name: string;
  value: string;
  weightKg: string;
  priceAdjustment: string;
  pricePerKg: string;
  imageUrl: string | null;
  displayOrder: string;
}

export default function CakeOptionsPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.CAKE_OPTIONS_MANAGE);
  const list = useQuery({ queryKey: ["admin-cake-options"], queryFn: admin.cakeOptions.list, enabled: allowed });
  const [editing, setEditing] = useState<{ id: string | null; type: CakeOptionType; draft: Draft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-cake-options"] });

  const save = useMutation({
    mutationFn: async (e: NonNullable<typeof editing>) => {
      const d = e.draft;
      const body = {
        name: d.name,
        value: d.value.trim() || null,
        weightKg: e.type === "WEIGHT" ? d.weightKg.trim() || null : null,
        priceAdjustment: d.priceAdjustment.trim() || "0",
        pricePerKg: e.type === "FLAVOUR" ? d.pricePerKg.trim() || null : null,
        imageUrl: d.imageUrl,
        displayOrder: Number(d.displayOrder) || 0,
      };
      if (e.id) {
        const r = validate(updateCakeOptionSchema, body);
        if (!r.ok) throw r.errors;
        return admin.cakeOptions.update(e.id, r.data);
      }
      const r = validate(cakeOptionSchema, { ...body, type: e.type });
      if (!r.ok) throw r.errors;
      return admin.cakeOptions.create(r.data);
    },
    onSuccess: () => {
      setEditing(null);
      return refresh();
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const toggle = useMutation({ mutationFn: (o: CakeOption) => admin.cakeOptions.update(o.id, { isActive: !o.isActive }), onSettled: refresh });

  if (!allowed) return <NoAccess />;
  const open = (type: CakeOptionType, o?: CakeOption) => {
    setErrors({});
    setEditing({
      id: o?.id ?? null,
      type,
      draft: { name: o?.name ?? "", value: o?.value ?? "", weightKg: o?.weightKg ?? "", priceAdjustment: o?.priceAdjustment ?? "0", pricePerKg: o?.pricePerKg ?? "", imageUrl: o?.imageUrl ?? null, displayOrder: String(o?.displayOrder ?? 0) },
    });
  };
  const d = editing?.draft;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => editing && setEditing({ ...editing, draft: { ...editing.draft, [k]: v } });

  return (
    <>
      <PageHeader title="Cake options" sub="Choices in the custom cake builder. Turned-off options are hidden from customers." />
      <ErrorText error={list.error ?? toggle.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {TYPES.map((t) => {
            const rows = (list.data ?? []).filter((o) => o.type === t.type);
            return (
              <section key={t.type} className="card">
                <div className="flex items-start justify-between gap-2 border-b border-stone-100 p-4">
                  <div>
                    <h2 className="font-semibold">{t.label}</h2>
                    <p className="text-xs text-stone-500">{t.help}</p>
                  </div>
                  <button type="button" className="btn-outline" onClick={() => open(t.type)}>
                    Add
                  </button>
                </div>
                {rows.length === 0 ? <p className="p-4 text-sm text-stone-500">None yet.</p> : null}
                <ul>
                  {rows.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5 text-sm last:border-0">
                      <span>
                        <span className="font-medium">{o.name}</span>{" "}
                        <span className="text-stone-500">
                          {t.type === "WEIGHT" && o.weightKg ? `${Number(o.weightKg)} kg` : null}
                          {t.type === "FLAVOUR" && o.pricePerKg ? `${formatINR(o.pricePerKg)}/kg` : null}
                          {Number(o.priceAdjustment) > 0 ? ` +${formatINR(o.priceAdjustment)}` : null}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Toggle checked={o.isActive} label={o.isActive ? "On" : "Off"} disabled={toggle.isPending} onChange={() => toggle.mutate(o)} />
                        <button type="button" className="btn-ghost" onClick={() => open(t.type, o)}>
                          Edit
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <Modal open={!!editing} title={`${editing?.id ? "Edit" : "Add"} ${TYPES.find((t) => t.type === editing?.type)?.label.toLowerCase().replace(/s$/, "") ?? "option"}`} onClose={() => setEditing(null)}>
        {d && editing ? (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(editing);
            }}
          >
            <Field id="co-name" label="Name" required value={d.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
            {editing.type === "WEIGHT" ? <Field id="co-kg" label="Weight (kg)" inputMode="decimal" value={d.weightKg} onChange={(e) => set("weightKg", e.target.value)} error={errors.weightKg} /> : null}
            {editing.type === "FLAVOUR" ? <Field id="co-pkg" label="Price per kg (₹)" inputMode="decimal" value={d.pricePerKg} onChange={(e) => set("pricePerKg", e.target.value)} error={errors.pricePerKg} /> : null}
            <Field id="co-adj" label="Extra charge (₹)" inputMode="decimal" value={d.priceAdjustment} onChange={(e) => set("priceAdjustment", e.target.value)} error={errors.priceAdjustment} />
            {editing.type === "DESIGN" || editing.type === "SHAPE" || editing.type === "FLAVOUR" ? (
              <ImageInput id="co-img" label="Picture" purpose="CAKE_OPTION" value={d.imageUrl} onChange={(u) => set("imageUrl", u)} error={errors.imageUrl} />
            ) : null}
            <Field id="co-order" label="Display order" type="number" min={0} value={d.displayOrder} onChange={(e) => set("displayOrder", e.target.value)} error={errors.displayOrder} />
            <FormError message={errors._} />
            <button type="submit" className="btn-primary" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </button>
          </form>
        ) : null}
      </Modal>
    </>
  );
}
