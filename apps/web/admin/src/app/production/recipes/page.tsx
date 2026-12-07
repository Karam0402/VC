"use client";
import { formatDateTime, formatINR, type ProductionProduct, type Recipe } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { recipeSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { ItemPicker } from "@/components/ops/item-picker";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { production, qty, UNIT_OPTIONS } from "@/lib/ops";

export default function RecipesPage() {
  const { can } = useAuth();
  const [editing, setEditing] = useState<{ recipe: Recipe | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["recipes"], queryFn: () => production.recipes.list(), enabled: can(PERMISSIONS.PRODUCTION_VIEW) });
  if (!can(PERMISSIONS.PRODUCTION_VIEW)) return <NoAccess />;
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/production" className="text-brand-700 hover:underline">
          ← Production
        </Link>
      </p>
      <PageHeader title="Recipes" sub="What goes into each product, and what it costs to make at today's ingredient prices">
        {can(PERMISSIONS.RECIPES_MANAGE) ? (
          <button type="button" className="btn-primary" onClick={() => setEditing({ recipe: null })}>
            New recipe
          </button>
        ) : null}
      </PageHeader>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Recipe</th>
                <th className="th text-right">Makes</th>
                <th className="th text-right">Cost per piece</th>
                <th className="th text-right">Sells at</th>
                <th className="th text-right">Margin</th>
              </tr>
            </thead>
            <tbody>
              {(list.data ?? []).map((r) => (
                <tr key={r.id} className="border-t border-stone-100" data-testid="recipe-row">
                  <td className="td">
                    <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setOpenId(r.id)}>
                      {r.product.name}
                      {r.variant ? ` (${r.variant.name})` : ""}
                    </button>
                    <div className="text-xs text-stone-500">
                      {r.name} · version {r.version}
                    </div>
                  </td>
                  <td className="td text-right tabular-nums">{qty(r.yieldQuantity)}</td>
                  <td className="td text-right tabular-nums">
                    {formatINR(r.cost.perUnit)}
                    {r.cost.complete ? null : <div className="text-xs text-amber-800">Some prices missing</div>}
                  </td>
                  <td className="td text-right tabular-nums">{r.variant ? formatINR(r.variant.price) : "—"}</td>
                  <td className="td text-right tabular-nums">{r.cost.marginPercent !== null ? <Pill tone={r.cost.marginPercent < 30 ? "amber" : "green"}>{r.cost.marginPercent}%</Pill> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 ? <Empty>No recipes yet. Add one so production can work out what to take from the stores.</Empty> : null}
        </div>
      )}
      {editing ? <RecipeForm recipe={editing.recipe} onClose={() => setEditing(null)} /> : null}
      {openId ? <RecipeDetail id={openId} onClose={() => setOpenId(null)} onEdit={(r) => (setOpenId(null), setEditing({ recipe: r }))} /> : null}
    </>
  );
}

function RecipeDetail({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (r: Recipe) => void }) {
  const { can } = useAuth();
  const [shown, setShown] = useState(id);
  const q = useQuery({ queryKey: ["recipe", shown], queryFn: () => production.recipes.get(shown) });
  const r = q.data;
  return (
    <Modal open wide title={r ? `${r.product.name}${r.variant ? ` (${r.variant.name})` : ""}` : "Recipe"} onClose={onClose}>
      <ErrorText error={q.error} />
      {!r ? (
        <Skeleton />
      ) : (
        <div className="space-y-4" data-testid="recipe-detail">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>
              {r.name}, version {r.version}
            </span>
            {r.isActive ? <Pill tone="green">In use</Pill> : <Pill>Old version</Pill>}
            <span className="text-stone-500">
              makes {qty(r.yieldQuantity)} {(UNIT_OPTIONS.find((u) => u.value === r.yieldUnit)?.label.split(" ")[0] ?? "").toLowerCase()}
            </span>
            {can(PERMISSIONS.RECIPES_MANAGE) && r.isActive ? (
              <button type="button" className="btn-outline ml-auto" onClick={() => onEdit(r)}>
                Change recipe
              </button>
            ) : null}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Ingredient</th>
                <th className="th text-right">Quantity</th>
                <th className="th text-right">Loss</th>
                <th className="th text-right">Cost</th>
              </tr>
            </thead>
            <tbody>
              {r.ingredients.map((i) => (
                <tr key={i.inventoryItemId} className="border-t border-stone-100">
                  <td className="td">
                    {i.name}
                    {i.notes ? <div className="text-xs text-stone-500">{i.notes}</div> : null}
                  </td>
                  <td className="td text-right tabular-nums">{qty(i.quantity, i.unitLabel)}</td>
                  <td className="td text-right tabular-nums">{i.wastagePercent ? `${i.wastagePercent}%` : "—"}</td>
                  <td className="td text-right tabular-nums">{i.lineCost ? formatINR(i.lineCost) : <span className="text-amber-800">No price yet</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-right text-sm">
            Batch cost <strong>{formatINR(r.cost.batch)}</strong> · per piece <strong>{formatINR(r.cost.perUnit)}</strong>
            {r.cost.marginPercent !== null ? ` · margin ${r.cost.marginPercent}%` : ""}
          </p>
          {r.instructions ? <p className="text-sm whitespace-pre-line text-stone-700">{r.instructions}</p> : null}
          {r.history.length > 1 ? (
            <div className="text-sm">
              <h3 className="mb-1 font-semibold">Versions</h3>
              <div className="flex flex-wrap gap-2">
                {r.history.map((h) => (
                  <button key={h.id} type="button" className={h.id === r.id ? "btn-primary" : "btn-outline"} onClick={() => setShown(h.id)}>
                    v{h.version} · {formatDateTime(h.createdAt)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

function RecipeForm({ recipe, onClose }: { recipe: Recipe | null; onClose: () => void }) {
  const qc = useQueryClient();
  const products = useQuery({ queryKey: ["production-products"], queryFn: () => production.products() });
  const [productId, setProduct] = useState(recipe?.product.id ?? "");
  const [variantId, setVariant] = useState(recipe?.variant?.id ?? "");
  const [name, setName] = useState(recipe?.name ?? "");
  const [yieldQuantity, setYield] = useState(recipe ? qty(recipe.yieldQuantity) : "");
  const [yieldUnit, setUnit] = useState(recipe?.yieldUnit ?? "PIECE");
  const [instructions, setInstructions] = useState(recipe?.instructions ?? "");
  const [lines, setLines] = useState(recipe?.ingredients.map((i) => ({ id: i.inventoryItemId, name: i.name, unitLabel: i.unitLabel, quantity: qty(i.quantity), wastagePercent: String(i.wastagePercent || ""), notes: i.notes ?? "" })) ?? []);
  const [errors, setErrors] = useState<FieldErrors>({});
  const product: ProductionProduct | undefined = products.data?.find((p) => p.id === productId);
  const m = useMutation({
    mutationFn: () => {
      const r = validate(recipeSchema, {
        productId,
        productVariantId: variantId || null,
        name: name || product?.name || "",
        yieldQuantity,
        yieldUnit,
        instructions: instructions || undefined,
        ingredients: lines.map((l) => ({ inventoryItemId: l.id, quantity: l.quantity, wastagePercent: Number(l.wastagePercent) || 0, notes: l.notes || undefined })),
      });
      if (!r.ok) throw r.errors;
      return production.recipes.save(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recipes"] });
      void qc.invalidateQueries({ queryKey: ["recipe"] });
      void qc.invalidateQueries({ queryKey: ["production-products"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  const set = (id: string, patch: Partial<(typeof lines)[number]>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  return (
    <Modal open wide title={recipe ? `New version: ${recipe.product.name}` : "New recipe"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._ ?? errors.ingredients} />
        {recipe ? <p className="text-sm text-stone-600">Saving creates version {recipe.version + 1}. Past production keeps the version it was made with.</p> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="rec-product" label="Product" error={errors.productId}>
            <select id="rec-product" className="input" value={productId} disabled={!!recipe} onChange={(e) => (setProduct(e.target.value), setVariant(""))}>
              <option value="">Choose a product</option>
              {(products.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          {product && product.variants.length > 1 ? (
            <Field id="rec-variant" label="Size" error={errors.productVariantId}>
              <select id="rec-variant" className="input" value={variantId} disabled={!!recipe} onChange={(e) => setVariant(e.target.value)}>
                <option value="">All sizes</option>
                {product.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <Field id="rec-name" label="Recipe name" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} placeholder={product?.name ?? "e.g. Butter croissant"} />
          <div className="grid grid-cols-2 gap-2">
            <Field id="rec-yield" label="One batch makes" inputMode="decimal" value={yieldQuantity} error={errors.yieldQuantity} onChange={(e) => setYield(e.target.value)} />
            <Field id="rec-unit" label="Unit">
              <select id="rec-unit" className="input" value={yieldUnit} onChange={(e) => setUnit(e.target.value as typeof yieldUnit)}>
                {UNIT_OPTIONS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>
        <ItemPicker label="Add ingredient" kinds={["RAW_MATERIAL", "PACKAGING"]} exclude={lines.map((l) => l.id)} onPick={(i) => setLines([...lines, { id: i.id, name: i.name, unitLabel: i.unitLabel, quantity: "", wastagePercent: "", notes: "" }])} />
        {lines.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Ingredient</th>
                <th className="th w-28">Quantity</th>
                <th className="th w-24">Loss %</th>
                <th className="th">Note</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, n) => (
                <tr key={l.id}>
                  <td className="td">
                    {l.name} <span className="text-xs text-stone-500">({l.unitLabel})</span>
                  </td>
                  <td className="td">
                    <input className={`input ${errors[`ingredients.${n}.quantity`] ? "border-red-500" : ""}`} aria-label={`${l.name} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => set(l.id, { quantity: e.target.value })} />
                  </td>
                  <td className="td">
                    <input className="input" aria-label={`${l.name} loss percent`} inputMode="decimal" value={l.wastagePercent} onChange={(e) => set(l.id, { wastagePercent: e.target.value })} />
                  </td>
                  <td className="td">
                    <input className="input" aria-label={`${l.name} note`} value={l.notes} onChange={(e) => set(l.id, { notes: e.target.value })} />
                  </td>
                  <td className="td">
                    <button type="button" className="btn-ghost" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <div>
          <label htmlFor="rec-steps" className="label">
            Method
          </label>
          <textarea id="rec-steps" className="input min-h-24" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Save recipe
          </button>
        </div>
      </form>
    </Modal>
  );
}
