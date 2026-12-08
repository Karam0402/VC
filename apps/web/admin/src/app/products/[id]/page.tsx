"use client";
import { DIET_LABEL, formatINR, type AdminProduct } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { addonSchema, updateProductSchema, updateVariantSchema, variantSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { draftFrom, draftToBody, emptyVariant, ProductFields, variantBody, VariantFields, type ProductDraft, type VariantDraft } from "@/components/product-form";
import { NoAccess } from "@/components/shell";
import { ErrorText, Modal, PageHeader, Pill, Skeleton, Toggle } from "@/components/ui";
import { admin, api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

type P = AdminProduct;
const key = (id: string) => ["admin-product", id];

function useSave(id: string) {
  const qc = useQueryClient();
  // Sub-resource endpoints return only the changed row, so reload the whole product.
  return () => {
    void qc.invalidateQueries({ queryKey: key(id) });
    void qc.invalidateQueries({ queryKey: ["admin-products"] });
  };
}

function Details({ product, canEdit }: { product: P; canEdit: boolean }) {
  const [draft, setDraft] = useState<ProductDraft>(() => draftFrom(product));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saved, setSaved] = useState(false);
  const save = useSave(product.id);
  const m = useMutation({
    mutationFn: (body: unknown) => admin.products.update(product.id, body),
    onSuccess: (p) => {
      save();
      setDraft(draftFrom(p));
      setSaved(true);
    },
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <form
      className="card p-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setSaved(false);
        const r = validate(updateProductSchema, draftToBody(draft));
        if (!r.ok) return setErrors(r.errors);
        setErrors({});
        m.mutate(r.data);
      }}
    >
      <fieldset disabled={!canEdit} className="space-y-4">
        <ProductFields value={draft} onChange={(v) => { setDraft(v); setSaved(false); }} errors={errors} />
        <FormError message={errors._} />
        {canEdit ? (
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={m.isPending}>
              {m.isPending ? "Saving…" : "Save details"}
            </button>
            {saved ? <span role="status" className="text-sm text-green-800">Saved</span> : null}
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

function toVariantDraft(v: P["variants"][number]): VariantDraft {
  return { name: v.name, sku: v.sku, mrp: v.mrp, sellingPrice: v.sellingPrice, costPrice: v.costPrice ?? "", weightGrams: v.weightGrams ? String(v.weightGrams) : "", servesPeople: v.servesPeople ? String(v.servesPeople) : "", barcode: v.barcode ?? "", trackStock: v.trackStock, isDefault: v.isDefault };
}

function Variants({ product, canEdit }: { product: P; canEdit: boolean }) {
  const save = useSave(product.id);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ id: string | null; draft: VariantDraft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: async ({ id, draft }: { id: string | null; draft: VariantDraft }) => {
      const body = variantBody(draft);
      if (!id) {
        const r = validate(variantSchema, body);
        if (!r.ok) throw r.errors;
        return admin.products.addVariant(product.id, r.data);
      }
      const { sku: _sku, isDefault, ...rest } = body;
      const r = validate(updateVariantSchema, { ...rest, ...(isDefault ? { isDefault: true } : {}) });
      if (!r.ok) throw r.errors;
      return admin.products.updateVariant(product.id, id, r.data);
    },
    onSuccess: () => {
      save();
      setEditing(null);
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const toggle = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => admin.products.updateVariant(product.id, id, { isActive }),
    onSuccess: save,
  });
  const remove = useMutation({
    mutationFn: (id: string) => admin.products.removeVariant(product.id, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(product.id) }),
  });

  return (
    <section className="card">
      <div className="flex items-center justify-between border-b border-stone-100 p-4">
        <h2 className="font-semibold">Sizes and prices</h2>
        {canEdit ? (
          <button type="button" className="btn-outline" onClick={() => { setErrors({}); setEditing({ id: null, draft: { ...emptyVariant, name: "" } }); }}>
            Add option
          </button>
        ) : null}
      </div>
      <ErrorText error={toggle.error ?? remove.error} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className="th">Option</th>
              <th className="th">SKU</th>
              <th className="th text-right">MRP</th>
              <th className="th text-right">Price</th>
              <th className="th text-right">Cost</th>
              <th className="th">On sale</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {product.variants.map((v) => (
              <tr key={v.id} className="border-t border-stone-100" data-testid="variant-row">
                <td className="td">
                  {v.name} {v.isDefault ? <Pill tone="brand">Default</Pill> : null}
                </td>
                <td className="td font-mono text-xs">{v.sku}</td>
                <td className="td text-right tabular-nums">{formatINR(v.mrp)}</td>
                <td className="td text-right tabular-nums">{formatINR(v.sellingPrice)}</td>
                <td className="td text-right tabular-nums">{v.costPrice ? formatINR(v.costPrice) : "—"}</td>
                <td className="td">
                  <Toggle checked={v.isActive} disabled={!canEdit} label={v.isActive ? "On" : "Off"} onChange={(isActive) => toggle.mutate({ id: v.id, isActive })} />
                </td>
                <td className="td text-right whitespace-nowrap">
                  {canEdit ? (
                    <>
                      <button type="button" className="btn-ghost" onClick={() => { setErrors({}); setEditing({ id: v.id, draft: toVariantDraft(v) }); }}>
                        Edit
                      </button>
                      {product.variants.length > 1 ? (
                        <button type="button" className="btn-ghost text-red-700" onClick={() => remove.mutate(v.id)} disabled={remove.isPending}>
                          Remove
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!editing} wide title={editing?.id ? "Edit option" : "Add option"} onClose={() => setEditing(null)}>
        {editing ? (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              m.mutate(editing);
            }}
            className="space-y-4"
          >
            <VariantFields prefix="" value={editing.draft} errors={errors} lockSku={!!editing.id} onChange={(draft) => setEditing({ ...editing, draft })} />
            <FormError message={errors._} />
            <button type="submit" className="btn-primary" disabled={m.isPending}>
              {m.isPending ? "Saving…" : "Save option"}
            </button>
          </form>
        ) : null}
      </Modal>
    </section>
  );
}

interface AddonDraft {
  groupName: string;
  name: string;
  price: string;
  dietType: "VEG" | "EGG" | "NON_VEG";
  maxQuantity: string;
}

function Addons({ product, canEdit }: { product: P; canEdit: boolean }) {
  const save = useSave(product.id);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<{ id: string | null; draft: AddonDraft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: async ({ id, draft }: { id: string | null; draft: AddonDraft }) => {
      const r = validate(addonSchema, { groupName: draft.groupName.trim() || null, name: draft.name, price: draft.price.trim(), dietType: draft.dietType, maxQuantity: Number(draft.maxQuantity) });
      if (!r.ok) throw r.errors;
      return id ? admin.products.updateAddon(product.id, id, r.data) : admin.products.addAddon(product.id, r.data);
    },
    onSuccess: () => {
      save();
      setEditing(null);
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const toggle = useMutation({ mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => admin.products.updateAddon(product.id, id, { isActive }), onSuccess: save });
  const remove = useMutation({ mutationFn: (id: string) => admin.products.removeAddon(product.id, id), onSuccess: () => qc.invalidateQueries({ queryKey: key(product.id) }) });
  const d = editing?.draft;
  const set = <K extends keyof AddonDraft>(k: K, v: AddonDraft[K]) => editing && setEditing({ ...editing, draft: { ...editing.draft, [k]: v } });

  return (
    <section className="card">
      <div className="flex items-center justify-between border-b border-stone-100 p-4">
        <div>
          <h2 className="font-semibold">Add-ons</h2>
          <p className="text-xs text-stone-500">Extras the customer can pick, such as extra cheese or a candle.</p>
        </div>
        {canEdit ? (
          <button type="button" className="btn-outline" onClick={() => { setErrors({}); setEditing({ id: null, draft: { groupName: "", name: "", price: "", dietType: "VEG", maxQuantity: "1" } }); }}>
            Add add-on
          </button>
        ) : null}
      </div>
      <ErrorText error={toggle.error ?? remove.error} />
      {product.addons.length === 0 ? <p className="p-4 text-sm text-stone-500">No add-ons.</p> : null}
      <ul>
        {product.addons.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 p-4 text-sm first:border-0">
            <span>
              {a.groupName ? <span className="text-stone-500">{a.groupName}: </span> : null}
              {a.name} · {formatINR(a.price)} <span className="text-xs text-stone-500">({DIET_LABEL[a.dietType]}, up to {a.maxQuantity})</span>
            </span>
            <span className="flex items-center gap-2">
              <Toggle checked={a.isActive} disabled={!canEdit} label={a.isActive ? "On" : "Off"} onChange={(isActive) => toggle.mutate({ id: a.id, isActive })} />
              {canEdit ? (
                <>
                  <button type="button" className="btn-ghost" onClick={() => { setErrors({}); setEditing({ id: a.id, draft: { groupName: a.groupName ?? "", name: a.name, price: a.price, dietType: a.dietType === "VEGAN" ? "VEG" : a.dietType, maxQuantity: String(a.maxQuantity) } }); }}>
                    Edit
                  </button>
                  <button type="button" className="btn-ghost text-red-700" onClick={() => remove.mutate(a.id)}>
                    Remove
                  </button>
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <Modal open={!!editing} title={editing?.id ? "Edit add-on" : "Add add-on"} onClose={() => setEditing(null)}>
        {d ? (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (editing) m.mutate(editing);
            }}
          >
            <Field id="a-name" label="Name" required value={d.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
            <Field id="a-group" label="Group (optional)" hint="e.g. Toppings" value={d.groupName} onChange={(e) => set("groupName", e.target.value)} error={errors.groupName} />
            <div className="grid grid-cols-3 gap-3">
              <Field id="a-price" label="Price (₹)" inputMode="decimal" value={d.price} onChange={(e) => set("price", e.target.value)} error={errors.price} />
              <Field id="a-max" label="Max qty" type="number" min={1} max={20} value={d.maxQuantity} onChange={(e) => set("maxQuantity", e.target.value)} error={errors.maxQuantity} />
              <Field id="a-diet" label="Diet" error={errors.dietType}>
                <select id="a-diet" className="input" value={d.dietType} onChange={(e) => set("dietType", e.target.value as AddonDraft["dietType"])}>
                  <option value="VEG">Veg</option>
                  <option value="EGG">Egg</option>
                  <option value="NON_VEG">Non-veg</option>
                </select>
              </Field>
            </div>
            <FormError message={errors._} />
            <button type="submit" className="btn-primary" disabled={m.isPending}>
              {m.isPending ? "Saving…" : "Save add-on"}
            </button>
          </form>
        ) : null}
      </Modal>
    </section>
  );
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

function Images({ product, canEdit }: { product: P; canEdit: boolean }) {
  const save = useSave(product.id);
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (!IMAGE_TYPES.includes(file.type)) throw new Error("Use a JPG, PNG or WebP image.");
      if (file.size > 5 * 1024 * 1024) throw new Error("Images must be 5 MB or smaller.");
      const up = await api.uploads.upload(file, "PRODUCT_IMAGE", file.size);
      return admin.products.addImage(product.id, { ...up, altText: product.name, isPrimary: product.images.length === 0 });
    },
    onSuccess: save,
    onError: (e) => setProblem(e instanceof Error ? e.message : "Upload failed"),
  });
  const primary = useMutation({ mutationFn: (imageId: string) => admin.products.updateImage(product.id, imageId, { isPrimary: true }), onSuccess: save });
  const remove = useMutation({ mutationFn: (imageId: string) => admin.products.removeImage(product.id, imageId), onSuccess: () => qc.invalidateQueries({ queryKey: key(product.id) }) });

  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Photos</h2>
        {canEdit ? (
          <>
            <input
              ref={input}
              type="file"
              accept={IMAGE_TYPES.join(",")}
              className="sr-only"
              aria-label="Upload photo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                setProblem(null);
                if (f) upload.mutate(f);
              }}
            />
            <button type="button" className="btn-outline" disabled={upload.isPending || product.images.length >= 15} onClick={() => input.current?.click()}>
              {upload.isPending ? "Uploading…" : "Upload photo"}
            </button>
          </>
        ) : null}
      </div>
      {problem ? <p role="alert" className="mb-2 text-sm text-red-700">{problem}</p> : null}
      <ErrorText error={primary.error ?? remove.error} />
      {product.images.length === 0 ? <p className="text-sm text-stone-500">No photos yet. Products with a photo sell better.</p> : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {product.images.map((img) => (
          <li key={img.id} className="overflow-hidden rounded-lg border border-stone-200">
            <img src={img.url} alt={img.altText ?? ""} className="aspect-square w-full object-cover" />
            <div className="flex flex-wrap items-center justify-between gap-1 p-2 text-xs">
              {img.isPrimary ? (
                <Pill tone="brand">Main photo</Pill>
              ) : canEdit ? (
                <button type="button" className="text-brand-700 hover:underline" onClick={() => primary.mutate(img.id)}>
                  Make main
                </button>
              ) : (
                <span />
              )}
              {canEdit ? (
                <button type="button" className="text-red-700 hover:underline" onClick={() => remove.mutate(img.id)}>
                  Delete
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function endOfTodayIST(): string {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return new Date(`${day}T23:59:59+05:30`).toISOString();
}

function Availability({ product, canEdit }: { product: P; canEdit: boolean }) {
  const qc = useQueryClient();
  const all = product.availabilityRules.find((r) => r.dayOfWeek === null);
  const soldOut = product.availabilityRules.some((r) => r.outOfStockUntil && new Date(r.outOfStockUntil) > new Date());
  const [from, setFrom] = useState(all?.availableFrom ?? "");
  const [to, setTo] = useState(all?.availableTo ?? "");
  const [limit, setLimit] = useState(all?.dailyLimit ? String(all.dailyLimit) : "");
  const [saved, setSaved] = useState(false);
  const m = useMutation({
    mutationFn: (body: Parameters<typeof admin.products.setAvailability>[1]) => admin.products.setAvailability(product.id, body),
    onSuccess: () => {
      setSaved(true);
      return qc.invalidateQueries({ queryKey: key(product.id) });
    },
  });
  const rule = () => ({ dayOfWeek: null, isAvailable: true, availableFrom: from || null, availableTo: to || null, dailyLimit: limit ? Number(limit) : null });

  return (
    <section className="card p-4">
      <h2 className="mb-1 font-semibold">Availability</h2>
      <p className="mb-3 text-sm text-stone-600">
        {product.availability.available ? "Customers can order this now." : "Customers can't order this right now."}
      </p>
      <div className="mb-4">
        <Toggle
          checked={soldOut}
          disabled={!canEdit || m.isPending}
          label="Sold out for today"
          onChange={(on) => m.mutate({ outOfStockUntil: on ? endOfTodayIST() : null, rules: [rule()] })}
        />
      </div>
      <form
        className="grid items-end gap-3 sm:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          m.mutate({ rules: [rule()] });
        }}
      >
        <Field id="av-from" label="Served from" type="time" value={from} onChange={(e) => setFrom(e.target.value)} disabled={!canEdit} />
        <Field id="av-to" label="Served until" type="time" value={to} onChange={(e) => setTo(e.target.value)} disabled={!canEdit} />
        <Field id="av-limit" label="Daily limit" type="number" min={1} value={limit} onChange={(e) => setLimit(e.target.value)} disabled={!canEdit} hint="Empty means no limit." />
        {canEdit ? (
          <button type="submit" className="btn-outline" disabled={m.isPending}>
            Save hours
          </button>
        ) : null}
      </form>
      {saved ? <p role="status" className="mt-2 text-sm text-green-800">Saved</p> : null}
      <ErrorText error={m.error} />
    </section>
  );
}

function Inner() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const q = useQuery({ queryKey: key(id), queryFn: () => admin.products.get(id) });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const del = useMutation({ mutationFn: () => admin.products.remove(id), onSuccess: () => router.push("/products") });
  const [justCreated, setJustCreated] = useState(params.get("created") === "1");
  useEffect(() => {
    if (justCreated) router.replace(`/products/${id}`);
  }, [justCreated, id, router]);

  if (q.isPending) return <Skeleton h="h-96" />;
  if (q.isError) return <ErrorText error={q.error} />;
  const p = q.data;
  const canEdit = can(PERMISSIONS.PRODUCTS_UPDATE);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/products" className="text-brand-700 hover:underline">
          ← Products
        </Link>
      </p>
      <PageHeader title={p.name} sub={`${p.category.name} · ${p.totalSold} sold`}>
        {p.isActive ? <Pill tone="green">On sale</Pill> : <Pill>Off</Pill>}
        {can(PERMISSIONS.PRODUCTS_DELETE) ? (
          <button type="button" className="btn-outline text-red-700" onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
        ) : null}
      </PageHeader>
      {justCreated ? (
        <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-900">
          Product saved. Add a photo so customers can see it.{" "}
          <button type="button" className="underline" onClick={() => setJustCreated(false)}>
            Dismiss
          </button>
        </p>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-5">
        <div className="space-y-4 xl:col-span-3">
          <Details key={p.id} product={p} canEdit={canEdit} />
        </div>
        <div className="space-y-4 xl:col-span-2">
          <Images product={p} canEdit={canEdit} />
          <Availability product={p} canEdit={canEdit} />
        </div>
      </div>
      <div className="mt-4 space-y-4">
        <Variants product={p} canEdit={canEdit} />
        <Addons product={p} canEdit={canEdit} />
      </div>
      <Modal open={confirmDelete} title={`Delete ${p.name}?`} onClose={() => setConfirmDelete(false)}>
        <p className="mb-4 text-sm text-stone-600">It disappears from the menu. Past orders and invoices keep their copy of it. To hide it for a while, turn it off instead.</p>
        <ErrorText error={del.error} />
        <button type="button" className="btn-danger" onClick={() => del.mutate()} disabled={del.isPending}>
          {del.isPending ? "Deleting…" : "Delete product"}
        </button>
      </Modal>
    </>
  );
}

export default function ProductPage() {
  const { can } = useAuth();
  if (!can(PERMISSIONS.PRODUCTS_VIEW)) return <NoAccess />;
  return (
    <Suspense fallback={<Skeleton h="h-96" />}>
      <Inner />
    </Suspense>
  );
}
