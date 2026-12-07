"use client";
import type { CategoryNode } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { createCategorySchema, updateCategorySchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { ImageInput } from "@/components/image-input";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton } from "@/components/ui";
import { admin } from "@/lib/api";
import { flattenCategories } from "@/lib/categories";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

interface Draft {
  name: string;
  slug: string;
  parentId: string;
  catalogType: "FOOD" | "BAKERY";
  description: string;
  imageUrl: string | null;
  displayOrder: string;
  isActive: boolean;
  showOnHome: boolean;
}
const empty: Draft = { name: "", slug: "", parentId: "", catalogType: "BAKERY", description: "", imageUrl: null, displayOrder: "0", isActive: true, showOnHome: false };

export default function CategoriesPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.PRODUCTS_VIEW) || can(PERMISSIONS.CATEGORIES_MANAGE);
  const canEdit = can(PERMISSIONS.CATEGORIES_MANAGE);
  const tree = useQuery({ queryKey: ["admin-categories"], queryFn: admin.categories.tree, enabled: allowed });
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [toDelete, setToDelete] = useState<CategoryNode | null>(null);

  const save = useMutation({
    mutationFn: async ({ id, draft }: { id: string | null; draft: Draft }) => {
      const body = {
        name: draft.name,
        ...(draft.slug.trim() ? { slug: draft.slug } : {}),
        parentId: draft.parentId || null,
        catalogType: draft.catalogType,
        description: draft.description.trim() || undefined,
        imageUrl: draft.imageUrl,
        displayOrder: Number(draft.displayOrder) || 0,
        isActive: draft.isActive,
        showOnHome: draft.showOnHome,
      };
      const r = validate(id ? updateCategorySchema : createCategorySchema, body);
      if (!r.ok) throw r.errors;
      return id ? admin.categories.update(id, r.data) : admin.categories.create(r.data);
    },
    onSuccess: () => {
      setEditing(null);
      return qc.invalidateQueries({ queryKey: ["admin-categories"] });
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => admin.categories.remove(id),
    onSuccess: () => {
      setToDelete(null);
      return qc.invalidateQueries({ queryKey: ["admin-categories"] });
    },
  });

  if (!allowed) return <NoAccess />;
  const flat = flattenCategories(tree.data ?? []);
  const d = editing?.draft;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => editing && setEditing({ ...editing, draft: { ...editing.draft, [k]: v } });
  const open = (id: string | null, draft: Draft) => {
    setErrors({});
    setEditing({ id, draft });
  };

  return (
    <>
      <PageHeader title="Categories" sub="Menu sections for the website, app and counter.">
        {canEdit ? (
          <button type="button" className="btn-primary" onClick={() => open(null, empty)}>
            New category
          </button>
        ) : null}
      </PageHeader>
      <ErrorText error={tree.error} />
      {tree.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="card">
          {flat.length === 0 ? <Empty>No categories yet.</Empty> : null}
          <ul>
            {flat.map(({ node: c, depth }) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3 last:border-0" data-testid="category-row">
                <div className="flex items-center gap-3" style={{ paddingLeft: depth * 24 }}>
                  {c.imageUrl ? <img src={c.imageUrl} alt="" className="size-9 rounded object-cover" /> : <div className="size-9 rounded bg-stone-100" />}
                  <div>
                    <p className="font-medium">
                      {c.name} {!c.isActive ? <Pill>Hidden</Pill> : null} {c.showOnHome ? <Pill tone="brand">On home page</Pill> : null}
                    </p>
                    <p className="text-xs text-stone-500">
                      {c.catalogType === "FOOD" ? "Food" : "Bakery"} · {c.productCount} product{c.productCount === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                {canEdit ? (
                  <div className="flex gap-1">
                    <button type="button" className="btn-ghost" onClick={() => open(null, { ...empty, parentId: c.id, catalogType: c.catalogType })}>
                      Add sub-category
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() =>
                        open(c.id, { name: c.name, slug: c.slug, parentId: c.parentId ?? "", catalogType: c.catalogType, description: c.description ?? "", imageUrl: c.imageUrl, displayOrder: String(c.displayOrder), isActive: c.isActive, showOnHome: c.showOnHome })
                      }
                    >
                      Edit
                    </button>
                    <button type="button" className="btn-ghost text-red-700" onClick={() => setToDelete(c)}>
                      Delete
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Modal open={!!editing} title={editing?.id ? "Edit category" : "New category"} onClose={() => setEditing(null)}>
        {d ? (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (editing) save.mutate(editing);
            }}
          >
            <Field id="c-name" label="Name" required value={d.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
            <div className="grid grid-cols-2 gap-3">
              <Field id="c-parent" label="Inside" error={errors.parentId}>
                <select id="c-parent" className="input" value={d.parentId} onChange={(e) => set("parentId", e.target.value)}>
                  <option value="">Top level</option>
                  {flat
                    .filter((c) => c.id !== editing?.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                </select>
              </Field>
              <Field id="c-type" label="Menu" error={errors.catalogType}>
                <select id="c-type" className="input" value={d.catalogType} onChange={(e) => set("catalogType", e.target.value as Draft["catalogType"])}>
                  <option value="BAKERY">Bakery</option>
                  <option value="FOOD">Food</option>
                </select>
              </Field>
            </div>
            <Field id="c-desc" label="Description" value={d.description} onChange={(e) => set("description", e.target.value)} error={errors.description} maxLength={500} />
            <ImageInput id="c-image" label="Image" purpose="CATEGORY_IMAGE" value={d.imageUrl} onChange={(url) => set("imageUrl", url)} error={errors.imageUrl} />
            <div className="grid grid-cols-2 gap-3">
              <Field id="c-slug" label="URL slug" hint="Made from the name when empty." value={d.slug} onChange={(e) => set("slug", e.target.value)} error={errors.slug} />
              <Field id="c-order" label="Display order" type="number" min={0} value={d.displayOrder} onChange={(e) => set("displayOrder", e.target.value)} error={errors.displayOrder} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-brand-600" checked={d.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Visible to customers
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-brand-600" checked={d.showOnHome} onChange={(e) => set("showOnHome", e.target.checked)} /> Show on the home page
            </label>
            <FormError message={errors._} />
            <button type="submit" className="btn-primary" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save category"}
            </button>
          </form>
        ) : null}
      </Modal>

      <Modal open={!!toDelete} title={`Delete ${toDelete?.name ?? ""}?`} onClose={() => setToDelete(null)}>
        <p className="mb-3 text-sm text-stone-600">Only empty categories can be deleted. Move its products and sub-categories first.</p>
        <ErrorText error={remove.error} />
        <button type="button" className="btn-danger" disabled={remove.isPending} onClick={() => toDelete && remove.mutate(toDelete.id)}>
          Delete category
        </button>
      </Modal>
    </>
  );
}
