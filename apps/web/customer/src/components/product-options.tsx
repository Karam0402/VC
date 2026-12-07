"use client";
import { availabilityMessage, formatINR, type ProductDetail } from "@erp/api-client";
import { rupeesToPaise } from "@erp/shared-types";
import Link from "next/link";
import { useMemo, useState } from "react";
import { errorMessage, useCart } from "./cart";
import { Price } from "./price";

/** Variant, add-on and quantity selection with a live total, and Add to cart. */
export function ProductOptions({ product }: { product: ProductDetail }) {
  const [variantId, setVariantId] = useState(product.variants.find((v) => v.isDefault)?.id ?? product.variants[0]?.id);
  const [addons, setAddons] = useState<Record<string, number>>({});
  const [qty, setQty] = useState(1);
  const variant = product.variants.find((v) => v.id === variantId);
  const maxQty = product.maxQtyPerOrder ?? 20;
  const unavailable = availabilityMessage(product.availability);
  const { add } = useCart();
  const [added, setAdded] = useState(false);

  function addToCart() {
    if (!variant) return;
    setAdded(false);
    add.mutate(
      { variantId: variant.id, quantity: qty, addons: Object.entries(addons).filter(([, n]) => n > 0).map(([addonId, quantity]) => ({ addonId, quantity })) },
      { onSuccess: () => setAdded(true) },
    );
  }

  const groups = useMemo(() => {
    const g = new Map<string, typeof product.addons>();
    for (const a of product.addons) g.set(a.groupName ?? "Add-ons", [...(g.get(a.groupName ?? "Add-ons") ?? []), a]);
    return [...g.entries()];
  }, [product.addons]);

  const totalPaise = useMemo(() => {
    if (!variant) return 0;
    const addonPaise = product.addons.reduce((s, a) => s + rupeesToPaise(a.price) * (addons[a.id] ?? 0), 0);
    return (rupeesToPaise(variant.sellingPrice) + addonPaise) * qty;
  }, [variant, addons, qty, product.addons]);

  return (
    <div className="space-y-6">
      {variant ? <Price selling={variant.sellingPrice} mrp={variant.mrp} size="lg" /> : null}

      {product.variants.length > 1 ? (
        <fieldset>
          <legend className="label">Choose size</legend>
          <div className="flex flex-wrap gap-2">
            {product.variants.map((v) => (
              <label key={v.id} className={`chip cursor-pointer ${v.id === variantId ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`}>
                <input type="radio" name="variant" className="sr-only" checked={v.id === variantId} onChange={() => setVariantId(v.id)} />
                {v.name}
                <span className="ml-2 font-semibold">{formatINR(v.sellingPrice)}</span>
                {v.servesPeople ? <span className="ml-1 text-xs text-stone-500">· serves {v.servesPeople}</span> : null}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {groups.map(([group, items]) => (
        <fieldset key={group}>
          <legend className="label">{group}</legend>
          <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
            {items.map((a) => {
              const n = addons[a.id] ?? 0;
              return (
                <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span>
                    {a.name} <span className="text-stone-500">+{formatINR(a.price)}</span>
                  </span>
                  {a.maxQuantity > 1 ? (
                    <span className="flex items-center gap-2">
                      <button type="button" className="btn-outline px-2 py-1" aria-label={`Fewer ${a.name}`} disabled={n === 0} onClick={() => setAddons({ ...addons, [a.id]: n - 1 })}>
                        −
                      </button>
                      <span className="w-4 text-center tabular-nums">{n}</span>
                      <button type="button" className="btn-outline px-2 py-1" aria-label={`More ${a.name}`} disabled={n >= a.maxQuantity} onClick={() => setAddons({ ...addons, [a.id]: n + 1 })}>
                        +
                      </button>
                    </span>
                  ) : (
                    <input type="checkbox" aria-label={a.name} className="size-4 accent-brand-500" checked={n > 0} onChange={(e) => setAddons({ ...addons, [a.id]: e.target.checked ? 1 : 0 })} />
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}

      {product.isCustomCake ? (
        <p className="rounded-lg bg-cream-100 p-3 text-sm">
          Want a different flavour, shape or a photo on top?{" "}
          <Link href={`/cakes/custom?product=${product.slug}`} className="font-semibold text-brand-700 underline">
            Design this cake
          </Link>
        </p>
      ) : null}
      {product.advanceOrderHours > 0 ? <p className="text-sm text-stone-600">Order at least {product.advanceOrderHours} hours ahead.</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-lg border border-stone-300">
          <button type="button" className="px-3 py-2" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty(qty - 1)}>
            −
          </button>
          <span className="w-8 text-center tabular-nums" aria-live="polite" data-testid="qty">
            {qty}
          </span>
          <button type="button" className="px-3 py-2" aria-label="Increase quantity" disabled={qty >= maxQty} onClick={() => setQty(qty + 1)}>
            +
          </button>
        </div>
        <button type="button" className="btn-primary flex-1 sm:flex-none" disabled={!!unavailable || !variant || add.isPending} data-testid="add-to-cart" onClick={addToCart}>
          {unavailable ?? (add.isPending ? "Adding…" : `Add to cart · ${formatINR(totalPaise / 100)}`)}
        </button>
      </div>
      {added ? (
        <p className="rounded-lg bg-veg/10 p-3 text-sm text-veg" role="status" data-testid="added">
          Added to your cart.{" "}
          <Link href="/cart" className="font-semibold underline">
            View cart
          </Link>
        </p>
      ) : null}
      {add.isError ? (
        <p className="text-sm text-red-700" role="alert">
          {errorMessage(add.error)}
        </p>
      ) : null}
      <p className="text-xs text-stone-500" data-testid="line-total">
        Total {formatINR(totalPaise / 100)} incl. add-ons · taxes calculated at checkout
      </p>
    </div>
  );
}
