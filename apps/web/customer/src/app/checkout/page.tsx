"use client";
import { ApiError, formatDay, formatINR, formatPhone, newIdempotencyKey, type CheckoutInput } from "@erp/api-client";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth, useRequireAuth } from "@/components/auth-context";
import { CART_KEY, errorMessage } from "@/components/cart";
import { api } from "@/lib/api";
import { payForOrder } from "@/lib/pay";

function Row({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className={`flex justify-between ${tone}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export default function CheckoutPage() {
  const ready = useRequireAuth();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();

  const [fulfillmentType, setFulfillment] = useState<"DELIVERY" | "PICKUP">("DELIVERY");
  const [addressId, setAddressId] = useState<string | undefined>();
  const [when, setWhen] = useState<"now" | "later">("now");
  const [date, setDate] = useState<string | undefined>();
  const [slotId, setSlotId] = useState<string | undefined>();
  const [usePoints, setUsePoints] = useState(false);
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState<"ONLINE" | "COD">("ONLINE");
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt: a retry after a network error reuses it, so the order is never created twice.
  const attemptKey = useRef<string | null>(null);

  const addresses = useQuery({ queryKey: ["me", "addresses"], queryFn: api.me.addresses, enabled: ready });
  const store = useQuery({ queryKey: ["store"], queryFn: api.store.info, enabled: ready });
  const slots = useQuery({ queryKey: ["store", "slots"], queryFn: () => api.store.slots(), enabled: ready && when === "later" });

  useEffect(() => {
    if (!addressId && addresses.data?.length) setAddressId((addresses.data.find((a) => a.isDefault) ?? addresses.data[0])!.id);
  }, [addresses.data, addressId]);
  useEffect(() => {
    if (store.data && !store.data.delivery.enabled && store.data.pickup.enabled) setFulfillment("PICKUP");
  }, [store.data]);

  const input = useMemo<CheckoutInput>(
    () => ({
      fulfillmentType,
      addressId: fulfillmentType === "DELIVERY" ? addressId : undefined,
      scheduledDate: when === "later" ? date : undefined,
      slotId: when === "later" ? slotId : undefined,
      loyaltyPoints: usePoints ? 1_000_000 : 0,
      notes: notes.trim() || undefined,
    }),
    [fulfillmentType, addressId, when, date, slotId, usePoints, notes],
  );
  const quote = useQuery({ queryKey: ["checkout-quote", input], queryFn: () => api.orders.quote(input), enabled: ready && (fulfillmentType === "PICKUP" || !!addressId || addresses.data?.length === 0), placeholderData: keepPreviousData });
  const q = quote.data;
  const loyaltyPoints = usePoints ? (q?.loyalty.pointsUsed ?? 0) : 0;

  useEffect(() => {
    if (q && !q.payment.online && q.payment.cod) setMethod("COD");
    if (q && q.payment.online && !q.payment.cod) setMethod("ONLINE");
  }, [q]);

  if (!ready) return <div className="h-64 animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  if (q && !q.items.length) {
    return (
      <div className="py-16 text-center">
        <p className="mb-4">Your cart is empty.</p>
        <Link href="/menu/bakery" className="btn-primary">
          Browse the menu
        </Link>
      </div>
    );
  }

  async function place() {
    setError(null);
    setPlacing(true);
    attemptKey.current ??= newIdempotencyKey();
    try {
      const { order, payment } = await api.orders.place({ checkout: { ...input, loyaltyPoints }, paymentMethod: method }, attemptKey.current);
      attemptKey.current = null;
      void qc.invalidateQueries({ queryKey: CART_KEY });
      if (!payment) return router.push(`/account/orders/${order.id}?placed=1`);
      const result = await payForOrder(order.id, payment, user);
      router.push(result.ok ? `/account/orders/${order.id}?placed=1` : `/account/orders/${order.id}?payment=${encodeURIComponent(result.message)}`);
    } catch (e) {
      if (e instanceof ApiError) attemptKey.current = null; // the server answered: a fresh attempt gets a fresh key
      setError(errorMessage(e));
      void quote.refetch();
      setPlacing(false);
    }
  }

  const days = slots.data ?? [];
  const day = days.find((d) => d.date === date) ?? days.find((d) => d.slots.some((s) => s.available));
  const problems = [...(q?.issues.map((i) => i.message) ?? []), ...(q?.blockers ?? [])];
  const deliveryOn = store.data?.delivery.enabled ?? true;
  const pickupOn = store.data?.pickup.enabled ?? true;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_380px]">
      <div className="space-y-8">
        <h1 className="font-display text-2xl font-bold text-choco-700">Checkout</h1>

        <section className="space-y-3">
          <h2 className="font-semibold">1. How would you like it?</h2>
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Delivery or pickup">
            {(
              [
                ["DELIVERY", "Delivery", deliveryOn ? `Within ${store.data?.delivery.radiusKm ?? "–"} km` : "Not available right now"],
                ["PICKUP", "Pickup", pickupOn ? (store.data ? `${store.data.branch.addressLine1}, ${store.data.branch.city}` : "From the store") : "Not available right now"],
              ] as const
            ).map(([v, label, hint]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={fulfillmentType === v}
                disabled={v === "DELIVERY" ? !deliveryOn : !pickupOn}
                onClick={() => setFulfillment(v)}
                className={`rounded-xl border p-3 text-left disabled:opacity-50 ${fulfillmentType === v ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-stone-200"}`}
              >
                <span className="block font-medium">{label}</span>
                <span className="text-xs text-stone-500">{hint}</span>
              </button>
            ))}
          </div>
        </section>

        {fulfillmentType === "DELIVERY" ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">2. Delivery address</h2>
              <Link href="/account/addresses?new=1&next=/checkout" className="text-sm font-medium text-brand-700 hover:underline">
                Add new address
              </Link>
            </div>
            {addresses.data?.length === 0 ? <p className="rounded-xl bg-cream-100 p-4 text-sm">Add an address to get your order delivered.</p> : null}
            <ul className="grid gap-3 sm:grid-cols-2">
              {addresses.data?.map((a) => (
                <li key={a.id}>
                  <label className={`block cursor-pointer rounded-xl border p-3 text-sm ${addressId === a.id ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-stone-200"}`} data-testid="checkout-address">
                    <input type="radio" name="address" className="sr-only" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                    <span className="block font-medium">
                      {a.label[0] + a.label.slice(1).toLowerCase()} · {a.recipientName}
                    </span>
                    <span className="text-stone-600">
                      {[a.addressLine1, a.addressLine2, a.city, a.pincode].filter(Boolean).join(", ")} · {formatPhone(a.phone)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="space-y-3">
          <h2 className="font-semibold">{fulfillmentType === "DELIVERY" ? "3" : "2"}. When?</h2>
          <div className="flex gap-2">
            <button type="button" className={`chip ${when === "now" ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`} onClick={() => setWhen("now")} aria-pressed={when === "now"}>
              As soon as possible
            </button>
            <button type="button" className={`chip ${when === "later" ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`} onClick={() => setWhen("later")} aria-pressed={when === "later"}>
              Schedule
            </button>
          </div>
          {when === "later" ? (
            slots.isLoading ? (
              <div className="h-24 animate-pulse rounded-xl bg-stone-100" />
            ) : days.every((d) => !d.slots.length) ? (
              <p className="text-sm text-stone-600">Scheduled orders aren&apos;t available right now.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {days.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      disabled={!d.slots.some((s) => s.available)}
                      onClick={() => (setDate(d.date), setSlotId(undefined))}
                      className={`chip shrink-0 disabled:opacity-40 ${day?.date === d.date && date ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`}
                    >
                      {formatDay(d.date)}
                    </button>
                  ))}
                </div>
                {date ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {day?.slots.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={!s.available}
                        onClick={() => setSlotId(s.id)}
                        className={`rounded-lg border p-2 text-left text-sm disabled:opacity-40 ${slotId === s.id ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-stone-200"}`}
                      >
                        <span className="block font-medium">{s.label}</span>
                        <span className="text-xs text-stone-500">{!s.available ? (s.reason === "FULL" ? "Full" : s.reason === "CLOSED" ? "Closed" : "Too soon") : Number(s.extraCharge) > 0 ? `+${formatINR(s.extraCharge)}` : `${s.startsAt}–${s.endsAt}`}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-stone-600">Pick a day.</p>
                )}
              </div>
            )
          ) : null}
        </section>

        <section className="space-y-3">
          <h2 className="font-semibold">Payment</h2>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Payment method">
            <button type="button" role="radio" aria-checked={method === "ONLINE"} disabled={!q?.payment.online} onClick={() => setMethod("ONLINE")} className={`rounded-xl border p-3 text-left disabled:opacity-50 ${method === "ONLINE" ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-stone-200"}`}>
              <span className="block font-medium">Pay online</span>
              <span className="text-xs text-stone-500">{q?.payment.online === false ? "Not available right now" : "UPI, cards, net banking, wallets"}</span>
            </button>
            <button type="button" role="radio" aria-checked={method === "COD"} disabled={!q?.payment.cod} onClick={() => setMethod("COD")} className={`rounded-xl border p-3 text-left disabled:opacity-50 ${method === "COD" ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-stone-200"}`}>
              <span className="block font-medium">{fulfillmentType === "PICKUP" ? "Pay at the store" : "Cash on delivery"}</span>
              <span className="text-xs text-stone-500">Cash or UPI when you receive it</span>
            </button>
          </div>
          <div>
            <label htmlFor="notes" className="label">
              Note for the store (optional)
            </label>
            <textarea id="notes" className="input min-h-16" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Gate code, less spicy, call on arrival…" />
          </div>
        </section>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="card space-y-4 p-5" aria-busy={quote.isFetching}>
          <h2 className="font-semibold">Order summary</h2>
          {q ? (
            <>
              <ul className="space-y-1 text-sm">
                {q.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3">
                    <span>
                      {i.quantity} × {i.productName}
                      {i.cake ? ` (${i.cake.weightKg} kg)` : ""}
                    </span>
                    <span className="tabular-nums">{formatINR(i.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              {q.loyalty.enabled && q.loyalty.balance > 0 ? (
                <label className="flex items-start gap-2 rounded-lg bg-cream-100 p-3 text-sm">
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-500" checked={usePoints} onChange={(e) => setUsePoints(e.target.checked)} data-testid="use-points" />
                  <span>
                    Use reward points <span className="text-stone-500">({q.loyalty.balance} available, 1 point = {formatINR(q.loyalty.pointValue)})</span>
                  </span>
                </label>
              ) : null}
              <dl className="space-y-1 border-t border-stone-200 pt-3 text-sm" data-testid="checkout-totals">
                <Row label="Items" value={formatINR(q.totals.subtotal)} />
                {Number(q.totals.couponDiscount) > 0 ? <Row label={`Coupon ${q.coupon?.code ?? ""}`} value={`−${formatINR(q.totals.couponDiscount)}`} tone="text-veg" /> : null}
                {Number(q.totals.loyaltyDiscount) > 0 ? <Row label={`Reward points (${q.loyalty.pointsUsed})`} value={`−${formatINR(q.totals.loyaltyDiscount)}`} tone="text-veg" /> : null}
                {fulfillmentType === "DELIVERY" ? <Row label="Delivery" value={Number(q.totals.deliveryCharge) > 0 ? formatINR(q.totals.deliveryCharge) : "Free"} /> : null}
                {Number(q.totals.slotCharge) > 0 ? <Row label="Time slot" value={formatINR(q.totals.slotCharge)} /> : null}
                <Row label={Number(q.totals.igst) > 0 ? "IGST" : "CGST + SGST"} value={formatINR(q.totals.tax)} tone="text-stone-500" />
                {Number(q.totals.roundOff) !== 0 ? <Row label="Round off" value={formatINR(q.totals.roundOff)} tone="text-stone-500" /> : null}
                <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold">
                  <dt>To pay</dt>
                  <dd className="tabular-nums" data-testid="checkout-total">
                    {formatINR(q.totals.total)}
                  </dd>
                </div>
              </dl>
              {q.coupon && !q.coupon.applied && q.coupon.message ? <p className="text-sm text-stone-600">{q.coupon.message}</p> : null}
              {problems.length ? (
                <ul className="space-y-1 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert" data-testid="checkout-problems">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : quote.isError ? (
            <p className="text-sm text-red-700">{errorMessage(quote.error)}</p>
          ) : (
            <div className="h-40 animate-pulse rounded-xl bg-stone-100" />
          )}
          {error ? (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" className="btn-primary w-full" disabled={!q?.canPlaceOrder || placing || quote.isFetching || (when === "later" && !slotId)} onClick={place} data-testid="place-order">
            {placing ? "Placing order…" : method === "ONLINE" ? `Pay ${q ? formatINR(q.totals.total) : ""}` : `Place order · ${q ? formatINR(q.totals.total) : ""}`}
          </button>
          <p className="text-xs text-stone-500">By placing the order you agree to the store&apos;s terms. Prices include GST.</p>
        </div>
      </aside>
    </div>
  );
}
