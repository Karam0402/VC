"use client";
import { PERMISSIONS } from "@erp/shared-types";
import { createProductSchema } from "@erp/validation";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { FormError } from "@/components/field";
import { draftToBody, emptyProduct, emptyVariant, ProductFields, variantBody, VariantFields, type ProductDraft, type VariantDraft } from "@/components/product-form";
import { NoAccess } from "@/components/shell";
import { PageHeader } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

export default function NewProductPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [draft, setDraft] = useState<ProductDraft>(emptyProduct);
  const [variants, setVariants] = useState<VariantDraft[]>([{ ...emptyVariant, isDefault: true }]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const create = useMutation({
    mutationFn: (body: unknown) => admin.products.create(body),
    onSuccess: (p) => router.push(`/products/${p.id}?created=1`),
    onError: (e) => setErrors(apiErrors(e)),
  });

  if (!can(PERMISSIONS.PRODUCTS_CREATE)) return <NoAccess />;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = validate(createProductSchema, { ...draftToBody(draft), variants: variants.map(variantBody), addons: [], images: [] });
    if (!r.ok) {
      setErrors(r.errors);
      return;
    }
    setErrors({});
    create.mutate(r.data);
  };

  return (
    <form onSubmit={submit} noValidate>
      <p className="mb-2 text-sm">
        <Link href="/products" className="text-brand-700 hover:underline">
          ← Products
        </Link>
      </p>
      <PageHeader title="New product" sub="Add photos and add-ons after saving." />
      <div className="space-y-6">
        <section className="card p-5">
          <ProductFields value={draft} onChange={setDraft} errors={errors} />
        </section>
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Sizes and prices</h2>
            <button type="button" className="btn-outline" onClick={() => setVariants([...variants, { ...emptyVariant, name: "" }])} disabled={variants.length >= 30}>
              Add option
            </button>
          </div>
          {errors.variants ? <p className="mb-2 text-sm text-red-700">{errors.variants}</p> : null}
          <div className="space-y-4">
            {variants.map((v, i) => (
              <div key={i} className="rounded-lg border border-stone-200 p-4">
                <VariantFields
                  prefix={`variants.${i}`}
                  value={v}
                  errors={errors}
                  onChange={(nv) => setVariants(variants.map((x, j) => (j === i ? nv : nv.isDefault ? { ...x, isDefault: false } : x)))}
                />
                {variants.length > 1 ? (
                  <button type="button" className="btn-ghost mt-2 text-red-700" onClick={() => setVariants(variants.filter((_, j) => j !== i))}>
                    Remove option
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </section>
        <FormError message={errors._} />
        <div className="flex gap-2">
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            {create.isPending ? "Saving…" : "Save product"}
          </button>
          <Link href="/products" className="btn-ghost">
            Cancel
          </Link>
        </div>
      </div>
    </form>
  );
}
