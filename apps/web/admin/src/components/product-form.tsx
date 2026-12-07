"use client";
import type { AdminProduct } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import { Field } from "@/components/field";
import { admin } from "@/lib/api";
import { flattenCategories } from "@/lib/categories";
import type { FieldErrors } from "@/lib/form";

export interface ProductDraft {
  name: string;
  categoryId: string;
  shortDescription: string;
  description: string;
  dietType: "VEG" | "EGG" | "NON_VEG";
  taxRateId: string;
  hsnCode: string;
  kitchenStation: "" | "FOOD_KITCHEN" | "BAKERY" | "BEVERAGE" | "NONE";
  prepTimeMinutes: string;
  advanceOrderHours: string;
  maxQtyPerOrder: string;
  tags: string;
  slug: string;
  metaTitle: string;
  metaDescription: string;
  isCustomCake: boolean;
  isFeatured: boolean;
  isRecommended: boolean;
  availableOnline: boolean;
  availableInPos: boolean;
  isActive: boolean;
}

export const emptyProduct: ProductDraft = {
  name: "",
  categoryId: "",
  shortDescription: "",
  description: "",
  dietType: "VEG",
  taxRateId: "",
  hsnCode: "",
  kitchenStation: "",
  prepTimeMinutes: "15",
  advanceOrderHours: "0",
  maxQtyPerOrder: "",
  tags: "",
  slug: "",
  metaTitle: "",
  metaDescription: "",
  isCustomCake: false,
  isFeatured: false,
  isRecommended: false,
  availableOnline: true,
  availableInPos: true,
  isActive: true,
};

export function draftFrom(p: AdminProduct): ProductDraft {
  return {
    name: p.name,
    categoryId: p.category.id,
    shortDescription: p.shortDescription ?? "",
    description: p.description ?? "",
    dietType: p.dietType === "VEGAN" ? "VEG" : p.dietType,
    taxRateId: p.taxRate?.id ?? "",
    hsnCode: p.hsnCode ?? "",
    kitchenStation: p.kitchenStation,
    prepTimeMinutes: String(p.prepTimeMinutes),
    advanceOrderHours: String(p.advanceOrderHours),
    maxQtyPerOrder: p.maxQtyPerOrder ? String(p.maxQtyPerOrder) : "",
    tags: p.tags.join(", "),
    slug: p.slug,
    metaTitle: p.metaTitle ?? "",
    metaDescription: p.metaDescription ?? "",
    isCustomCake: p.isCustomCake,
    isFeatured: p.isFeatured,
    isRecommended: p.isRecommended,
    availableOnline: p.availableOnline,
    availableInPos: p.availableInPos,
    isActive: p.isActive,
  };
}

const int = (v: string) => (v.trim() === "" ? NaN : Number(v));

/** The body for POST/PATCH; empty optional text becomes null. Validated against the API's zod schema by the caller. */
export function draftToBody(d: ProductDraft) {
  const nul = (v: string) => (v.trim() ? v.trim() : null);
  return {
    name: d.name.trim(),
    categoryId: d.categoryId,
    shortDescription: nul(d.shortDescription),
    description: nul(d.description),
    dietType: d.dietType,
    taxRateId: d.taxRateId || null,
    hsnCode: nul(d.hsnCode),
    ...(d.kitchenStation ? { kitchenStation: d.kitchenStation } : {}),
    prepTimeMinutes: int(d.prepTimeMinutes),
    advanceOrderHours: int(d.advanceOrderHours),
    maxQtyPerOrder: d.maxQtyPerOrder.trim() ? int(d.maxQtyPerOrder) : null,
    tags: d.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
    ...(d.slug.trim() ? { slug: d.slug.trim() } : {}),
    metaTitle: nul(d.metaTitle),
    metaDescription: nul(d.metaDescription),
    isCustomCake: d.isCustomCake,
    isFeatured: d.isFeatured,
    isRecommended: d.isRecommended,
    availableOnline: d.availableOnline,
    availableInPos: d.availableInPos,
    isActive: d.isActive,
  };
}

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <span className="block text-xs text-stone-500">{hint}</span> : null}
      </span>
    </label>
  );
}

export function ProductFields({ value, onChange, errors }: { value: ProductDraft; onChange: (v: ProductDraft) => void; errors: FieldErrors }) {
  const categories = useQuery({ queryKey: ["admin-categories"], queryFn: admin.categories.tree });
  const taxRates = useQuery({ queryKey: ["admin-tax-rates"], queryFn: admin.products.taxRates });
  const set = <K extends keyof ProductDraft>(k: K, v: ProductDraft[K]) => onChange({ ...value, [k]: v });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="p-name" label="Name" required value={value.name} onChange={(e) => set("name", e.target.value)} error={errors.name} maxLength={120} />
        <Field id="p-category" label="Category" error={errors.categoryId}>
          <select id="p-category" className="input" required value={value.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">Choose a category</option>
            {flattenCategories(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field id="p-short" label="Short description" hint="One line shown on product cards." value={value.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} error={errors.shortDescription} maxLength={200} />
      <Field id="p-desc" label="Full description" error={errors.description}>
        <textarea id="p-desc" className="input" rows={4} maxLength={5000} value={value.description} onChange={(e) => set("description", e.target.value)} />
      </Field>
      <div className="grid gap-4 md:grid-cols-3">
        <Field id="p-diet" label="Veg / egg / non-veg" error={errors.dietType}>
          <select id="p-diet" className="input" value={value.dietType} onChange={(e) => set("dietType", e.target.value as ProductDraft["dietType"])}>
            <option value="VEG">Veg</option>
            <option value="EGG">Contains egg</option>
            <option value="NON_VEG">Non-veg</option>
          </select>
        </Field>
        <Field id="p-tax" label="GST rate" error={errors.taxRateId} hint="Leave empty only for items with no GST.">
          <select id="p-tax" className="input" value={value.taxRateId} onChange={(e) => set("taxRateId", e.target.value)}>
            <option value="">No GST</option>
            {taxRates.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({Number(t.rate)}%)
              </option>
            ))}
          </select>
        </Field>
        <Field id="p-hsn" label="HSN / SAC code" inputMode="numeric" value={value.hsnCode} onChange={(e) => set("hsnCode", e.target.value)} error={errors.hsnCode} maxLength={8} />
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <Field id="p-station" label="Kitchen station" error={errors.kitchenStation}>
          <select id="p-station" className="input" value={value.kitchenStation} onChange={(e) => set("kitchenStation", e.target.value as ProductDraft["kitchenStation"])}>
            <option value="">From category</option>
            <option value="FOOD_KITCHEN">Food kitchen</option>
            <option value="BAKERY">Bakery</option>
            <option value="BEVERAGE">Beverages</option>
            <option value="NONE">None (ready to sell)</option>
          </select>
        </Field>
        <Field id="p-prep" label="Prep time (min)" type="number" min={0} value={value.prepTimeMinutes} onChange={(e) => set("prepTimeMinutes", e.target.value)} error={errors.prepTimeMinutes} />
        <Field id="p-advance" label="Order ahead (hours)" type="number" min={0} value={value.advanceOrderHours} onChange={(e) => set("advanceOrderHours", e.target.value)} error={errors.advanceOrderHours} hint="For cakes made to order." />
        <Field id="p-max" label="Max per order" type="number" min={1} value={value.maxQtyPerOrder} onChange={(e) => set("maxQtyPerOrder", e.target.value)} error={errors.maxQtyPerOrder} hint="Empty means no limit." />
      </div>
      <Field id="p-tags" label="Tags" hint="Comma separated, e.g. bestseller, spicy" value={value.tags} onChange={(e) => set("tags", e.target.value)} error={errors.tags} />
      <fieldset className="grid gap-3 rounded-lg border border-stone-200 p-4 md:grid-cols-3">
        <legend className="px-1 text-sm font-medium">Where it's sold</legend>
        <Check label="On sale" checked={value.isActive} onChange={(v) => set("isActive", v)} hint="Off hides it everywhere." />
        <Check label="Website and app" checked={value.availableOnline} onChange={(v) => set("availableOnline", v)} />
        <Check label="Counter (POS)" checked={value.availableInPos} onChange={(v) => set("availableInPos", v)} />
        <Check label="Featured on home page" checked={value.isFeatured} onChange={(v) => set("isFeatured", v)} />
        <Check label="Recommended" checked={value.isRecommended} onChange={(v) => set("isRecommended", v)} />
        <Check label="Custom cake" checked={value.isCustomCake} onChange={(v) => set("isCustomCake", v)} hint="Customer picks flavour, weight and message." />
      </fieldset>
      <details className="rounded-lg border border-stone-200 p-4">
        <summary className="cursor-pointer text-sm font-medium">Search engine settings</summary>
        <div className="mt-3 space-y-3">
          <Field id="p-slug" label="URL slug" hint="Made from the name when empty." value={value.slug} onChange={(e) => set("slug", e.target.value)} error={errors.slug} />
          <Field id="p-mtitle" label="Page title" maxLength={70} value={value.metaTitle} onChange={(e) => set("metaTitle", e.target.value)} error={errors.metaTitle} />
          <Field id="p-mdesc" label="Page description" maxLength={160} value={value.metaDescription} onChange={(e) => set("metaDescription", e.target.value)} error={errors.metaDescription} />
        </div>
      </details>
    </div>
  );
}

export interface VariantDraft {
  name: string;
  sku: string;
  mrp: string;
  sellingPrice: string;
  costPrice: string;
  weightGrams: string;
  servesPeople: string;
  barcode: string;
  trackStock: boolean;
  isDefault: boolean;
}
export const emptyVariant: VariantDraft = { name: "Regular", sku: "", mrp: "", sellingPrice: "", costPrice: "", weightGrams: "", servesPeople: "", barcode: "", trackStock: false, isDefault: false };

export function variantBody(v: VariantDraft) {
  const optInt = (s: string) => (s.trim() ? Number(s) : null);
  return {
    name: v.name.trim(),
    sku: v.sku.trim().toUpperCase(),
    barcode: v.barcode.trim() || null,
    mrp: v.mrp.trim(),
    sellingPrice: v.sellingPrice.trim(),
    costPrice: v.costPrice.trim() || null,
    weightGrams: optInt(v.weightGrams),
    servesPeople: optInt(v.servesPeople),
    trackStock: v.trackStock,
    isDefault: v.isDefault,
  };
}

export function VariantFields({ value, onChange, errors, prefix, lockSku }: { value: VariantDraft; onChange: (v: VariantDraft) => void; errors: FieldErrors; prefix: string; lockSku?: boolean }) {
  const set = <K extends keyof VariantDraft>(k: K, v: VariantDraft[K]) => onChange({ ...value, [k]: v });
  const e = (k: string) => errors[prefix ? `${prefix}.${k}` : k];
  const id = (k: string) => `v-${prefix || "x"}-${k}`;
  return (
    <div className="grid gap-3 md:grid-cols-4">
      <Field id={id("name")} label="Option name" hint="e.g. Regular, 500 g, Half kg" required value={value.name} onChange={(ev) => set("name", ev.target.value)} error={e("name")} />
      <Field id={id("sku")} label="SKU" required disabled={lockSku} value={value.sku} onChange={(ev) => set("sku", ev.target.value.toUpperCase())} error={e("sku")} hint={lockSku ? "SKUs can't be changed." : undefined} />
      <Field id={id("mrp")} label="MRP (₹)" required inputMode="decimal" value={value.mrp} onChange={(ev) => set("mrp", ev.target.value)} error={e("mrp")} />
      <Field id={id("price")} label="Selling price (₹)" required inputMode="decimal" value={value.sellingPrice} onChange={(ev) => set("sellingPrice", ev.target.value)} error={e("sellingPrice")} />
      <Field id={id("cost")} label="Cost price (₹)" inputMode="decimal" value={value.costPrice} onChange={(ev) => set("costPrice", ev.target.value)} error={e("costPrice")} hint="Staff only, for margins." />
      <Field id={id("weight")} label="Weight (g)" type="number" min={1} value={value.weightGrams} onChange={(ev) => set("weightGrams", ev.target.value)} error={e("weightGrams")} />
      <Field id={id("serves")} label="Serves" type="number" min={1} value={value.servesPeople} onChange={(ev) => set("servesPeople", ev.target.value)} error={e("servesPeople")} />
      <Field id={id("barcode")} label="Barcode" value={value.barcode} onChange={(ev) => set("barcode", ev.target.value)} error={e("barcode")} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-brand-600" checked={value.trackStock} onChange={(ev) => set("trackStock", ev.target.checked)} />
        Track stock
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-brand-600" checked={value.isDefault} onChange={(ev) => set("isDefault", ev.target.checked)} />
        Default option
      </label>
    </div>
  );
}
