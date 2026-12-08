"use client";
import { formatINR, type CartLine } from "@erp/api-client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth } from "@/components/auth-context";
import { errorMessage, useCart } from "@/components/cart";
import { DietMark } from "@/components/diet-mark";

function LineRow({ line, issue }: { line: CartLine; issue?: string }) {
  const { update, remove } = useCart();
  const busy = update.isPending || remove.isPending;
  return (
    <li className="flex gap-4 py-4" data-testid="cart-line">
      {line.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={line.imageUrl} alt="" className="size-20 shrink-0 rounded-xl object-cover" />
      ) : (
        <div className="size-20 shrink-0 rounded-xl bg-cream-100" />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <div>
            <Link href={`/p/${line.productSlug}`} className="flex items-center gap-2 font-medium hover:underline">
              <DietMark diet={line.dietType} />
              {line.productName}
            </Link>
            <p className="text-sm text-stone-500">{line.variantName}</p>
          </div>
          <p className="font-semibold tabular-nums">{formatINR(line.lineTotal)}</p>
        </div>
        {line.cake ? (
          <p className="text-sm text-stone-600">
            {line.cake.flavour} · {line.cake.weightKg} kg · {line.cake.isEggless ? "Eggless" : "With egg"} · {line.cake.shape}
            {line.cake.design ? ` · ${line.cake.design}` : ""}
            {line.cake.messageOnCake ? <span className="block">&ldquo;{line.cake.messageOnCake}&rdquo;</span> : null}
          </p>
        ) : null}
        {line.addons.length ? <p className="text-sm text-stone-600">+ {line.addons.map((a) => `${a.quantity > 1 ? `${a.quantity} × ` : ""}${a.name}`).join(", ")}</p> : null}
        {issue ? (
          <p className="text-sm text-red-700" role="alert">
            {issue}
          </p>
        ) : null}
        <div className="flex items-center gap-3 pt-1">
          <div className="flex items-center rounded-lg border border-stone-300 text-sm">
            <button type="button" className="px-3 py-1" aria-label={`Fewer ${line.productName}`} disabled={busy || line.quantity <= 1} onClick={() => update.mutate({ id: line.id, quantity: line.quantity - 1 })}>
              −
            </button>
            <span className="w-8 text-center tabular-nums" data-testid="line-qty">
              {line.quantity}
            </span>
            <button type="button" className="px-3 py-1" aria-label={`More ${line.productName}`} disabled={busy || line.quantity >= 50} onClick={() => update.mutate({ id: line.id, quantity: line.quantity + 1 })}>
              +
            </button>
          </div>
          <span className="text-sm text-stone-500">{formatINR(line.unitTotal)} each</span>
          <button type="button" className="ml-auto text-sm text-red-700 hover:underline" disabled={busy} onClick={() => remove.mutate(line.id)}>
            Remove
          </button>
        </div>
        {update.isError ? <p className="text-sm text-red-700">{errorMessage(update.error)}</p> : null}
      </div>
    </li>
  );
}

function CouponBox() {
  const { cart, applyCoupon, removeCoupon } = useCart();
  const [code, setCode] = useState("");
  if (cart?.coupon) {
    return (
      <div className="rounded-lg border border-dashed border-stone-300 p-3 text-sm" data-testid="coupon">
        <div className="flex items-center justify-between">
          <span className="font-semibold">{cart.coupon.code}</span>
          <button type="button" className="text-brand-700 hover:underline" onClick={() => removeCoupon.mutate()}>
            Remove
          </button>
        </div>
        {cart.coupon.applied ? <p className="text-veg">Coupon applied</p> : <p className="text-stone-600">{cart.coupon.message ?? "This coupon doesn't apply to your cart yet"}</p>}
      </div>
    );
  }
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) applyCoupon.mutate(code.trim().toUpperCase(), { onSuccess: () => setCode("") });
      }}
    >
      <label htmlFor="coupon" className="label">
        Coupon code
      </label>
      <div className="flex gap-2">
        <input id="coupon" className="input uppercase" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. WELCOME50" autoComplete="off" />
        <button className="btn-outline" disabled={applyCoupon.isPending || !code.trim()}>
          Apply
        </button>
      </div>
      {applyCoupon.isError ? (
        <p className="text-sm text-red-700" role="alert">
          {errorMessage(applyCoupon.error)}
        </p>
      ) : null}
    </form>
  );
}

function SkippedNotice() {
  const skipped = useSearchParams().get("skipped");
  return skipped ? (
    <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">
      Some items from that order aren&apos;t available any more and were left out: {skipped}
    </p>
  ) : null;
}

export default function CartPage() {
  const { cart, isLoading } = useCart();
  const { status } = useAuth();
  if (isLoading || !cart) return <div className="h-64 animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  if (!cart.items.length) {
    return (
      <div className="mx-auto max-w-md space-y-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-choco-700">Your cart is empty</h1>
        <p className="text-stone-600">Fresh cakes, snacks and meals are a few taps away.</p>
        <div className="flex justify-center gap-3">
          <Link href="/menu/bakery" className="btn-primary">
            Browse bakery
          </Link>
          <Link href="/menu/food" className="btn-outline">
            Order food
          </Link>
        </div>
      </div>
    );
  }
  const issueFor = (id: string) => cart.issues.find((i) => i.itemId === id)?.message;
  const blocking = cart.issues.length > 0;
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
      <section>
        <h1 className="font-display text-2xl font-bold text-choco-700">Your cart</h1>
        <Suspense>
          <SkippedNotice />
        </Suspense>
        <ul className="divide-y divide-stone-200">
          {cart.items.map((l) => (
            <LineRow key={l.id} line={l} issue={issueFor(l.id)} />
          ))}
        </ul>
      </section>
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="card space-y-4 p-5">
          <CouponBox />
          {cart.totals ? (
            <dl className="space-y-1 text-sm" data-testid="cart-totals">
              <div className="flex justify-between">
                <dt>Items ({cart.itemCount})</dt>
                <dd className="tabular-nums">{formatINR(cart.totals.subtotal)}</dd>
              </div>
              {Number(cart.totals.discount) > 0 ? (
                <div className="flex justify-between text-veg">
                  <dt>Coupon discount</dt>
                  <dd className="tabular-nums">−{formatINR(cart.totals.discount)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold">
                <dt>Total</dt>
                <dd className="tabular-nums" data-testid="cart-total">
                  {formatINR(cart.totals.total)}
                </dd>
              </div>
            </dl>
          ) : null}
          {cart.totals ? (
            <p className="text-xs text-stone-500">{cart.totals.taxIncluded ? "Prices include GST. " : ""}{cart.totals.note}.</p>
          ) : null}
          {blocking ? <p className="text-sm text-red-700">Remove or change the items marked above to continue.</p> : null}
          {status === "signedIn" ? (
            <Link href="/checkout" className={`btn-primary w-full ${blocking ? "pointer-events-none opacity-50" : ""}`} aria-disabled={blocking} data-testid="go-checkout">
              Checkout
            </Link>
          ) : (
            <Link href="/login?next=/checkout" className="btn-primary w-full" data-testid="go-checkout">
              Sign in to checkout
            </Link>
          )}
        </div>
      </aside>
    </div>
  );
}
