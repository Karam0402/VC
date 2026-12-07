"use client";
import {
  ApiError,
  formatINR,
  newIdempotencyKey,
  type PosBootstrap,
  type PosProduct,
  type PosSale,
} from "@erp/api-client";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth";
import { FormError } from "@/components/field";
import { CustomerPicker } from "@/components/pos/customer";
import { PayModal } from "@/components/pos/pay";
import { ReceiptModal } from "@/components/pos/receipt";
import { OpenShift, ShiftMenu } from "@/components/pos/shift";
import { ErrorText, Modal, Skeleton } from "@/components/ui";
import { apiErrors, type FieldErrors } from "@/lib/form";
import {
  addLine,
  cartBody,
  cartFromSale,
  emptyCart,
  pos,
  toPaise,
  useBootstrap,
  useCatalog,
  usePersistentCart,
  type Cart,
  type CartAddon,
} from "@/lib/pos";

const DIET_DOT: Record<string, string> = {
  VEG: "#15803d",
  VEGAN: "#15803d",
  EGG: "#ca8a04",
  NON_VEG: "#b91c1c",
};

export default function TillPage() {
  const boot = useBootstrap();
  if (boot.error)
    return (
      <div className="p-6">
        <ErrorText error={boot.error} />
      </div>
    );
  if (!boot.data)
    return (
      <div className="p-6">
        <Skeleton h="h-96" />
      </div>
    );
  if (!boot.data.session) return <OpenShift boot={boot.data} />;
  return <Till boot={boot.data} />;
}

function Till({ boot }: { boot: PosBootstrap }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const catalog = useCatalog();
  const [cart, setCart] = usePersistentCart(user?.id);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [picking, setPicking] = useState<{
    product: PosProduct;
    variantId?: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | "hold" | "held">(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const products = useMemo(() => catalog.data?.products ?? [], [catalog.data]);
  const session = boot.session!;

  // "/" jumps to the search box; barcode scanners type into it and press Enter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shown = useMemo(() => {
    const t = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        (!category || p.category.id === category) &&
        (!t ||
          p.name.toLowerCase().includes(t) ||
          p.variants.some((v) => v.sku.toLowerCase() === t || v.barcode === t)),
    );
  }, [products, search, category]);

  const choose = (p: PosProduct, variantId?: string) => {
    if ((variantId || p.variants.length === 1) && p.addons.length === 0) {
      setCart(addLine(cart, p, variantId ?? p.variants[0]!.id));
      setNotice(null);
    } else setPicking({ product: p, variantId });
  };

  const onScan = () => {
    const code = search.trim();
    if (!code) return;
    const lower = code.toLowerCase();
    for (const p of products) {
      const v = p.variants.find(
        (x) => x.barcode === code || x.sku.toLowerCase() === lower,
      );
      if (v) {
        choose(p, v.id);
        setSearch("");
        return;
      }
    }
    if (shown.length === 1) {
      choose(shown[0]!);
      setSearch("");
      return;
    }
    setNotice(
      shown.length
        ? "More than one item matches. Tap the one you want."
        : `Nothing on the counter menu matches “${code}”.`,
    );
  };

  const body = cart.lines.length ? cartBody(cart) : null;
  const quote = useQuery({
    queryKey: ["pos-quote", body],
    queryFn: () => pos.quote(body!),
    enabled: !!body,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });
  const quoteError = quote.error instanceof ApiError ? quote.error : null;
  const q = body && !quote.isPlaceholderData ? quote.data : undefined;

  const heldList = useQuery({
    queryKey: ["pos-held", session.id],
    queryFn: () => pos.sales.list({ status: "HELD", pageSize: 50 }),
  });
  const held = heldList.data?.data ?? [];

  const paid = (sale: PosSale) => {
    setPaying(false);
    setCart(emptyCart());
    setReceiptFor(sale.id);
    void qc.invalidateQueries({ queryKey: ["pos-held"] });
    void qc.invalidateQueries({ queryKey: ["pos-shift-report"] });
  };

  const setQty = (key: string, qty: number) =>
    setCart({
      ...cart,
      lines:
        qty <= 0
          ? cart.lines.filter((l) => l.key !== key)
          : cart.lines.map((l) =>
              l.key === key ? { ...l, quantity: Math.min(999, qty) } : l,
            ),
    });

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_1fr] lg:grid-cols-[1fr_400px] lg:grid-rows-1">
      {/* Menu */}
      <section
        aria-label="Menu"
        className="flex min-h-0 flex-col gap-3 overflow-hidden p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="min-w-60 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              onScan();
            }}
          >
            <label htmlFor="pos-search" className="sr-only">
              Search or scan barcode
            </label>
            <input
              id="pos-search"
              ref={searchRef}
              className="input py-2.5 text-base"
              placeholder="Search or scan a barcode  ( / )"
              autoComplete="off"
              autoFocus
              value={search}
              onChange={(e) => (setSearch(e.target.value), setNotice(null))}
            />
          </form>
          <ShiftMenu boot={boot} />
        </div>
        {notice ? (
          <p
            role="status"
            className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            {notice}
          </p>
        ) : null}
        <div
          className="flex gap-1 overflow-x-auto pb-1"
          role="group"
          aria-label="Categories"
        >
          <button
            type="button"
            aria-pressed={!category}
            className={`chip ${!category ? "border-brand-500 bg-brand-500 text-white" : "border-stone-300 bg-white"}`}
            onClick={() => setCategory(null)}
          >
            All
          </button>
          {catalog.data?.categories.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.id}
              className={`chip whitespace-nowrap ${category === c.id ? "border-brand-500 bg-brand-500 text-white" : "border-stone-300 bg-white"}`}
              onClick={() => setCategory(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        <ErrorText error={catalog.error} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          {catalog.isPending ? (
            <Skeleton h="h-64" />
          ) : shown.length ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
              {shown.map((p) => {
                const prices = p.variants.map((v) => Number(v.price));
                const min = Math.min(...prices);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      data-testid="pos-product"
                      className="flex h-full w-full flex-col rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-brand-400 active:scale-[.98]"
                      onClick={() => choose(p)}
                    >
                      <span className="flex items-start gap-1.5">
                        <span
                          aria-hidden
                          className="mt-1.5 size-2 shrink-0 rounded-full"
                          style={{
                            background: DIET_DOT[p.dietType] ?? "#a8a29e",
                          }}
                        />
                        <span className="text-sm leading-snug font-medium">
                          {p.name}
                        </span>
                      </span>
                      <span className="mt-auto pt-2 text-sm font-semibold text-choco-700 tabular-nums">
                        {prices.length > 1 && Math.max(...prices) !== min
                          ? "from "
                          : ""}
                        {formatINR(min)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="p-8 text-center text-sm text-stone-500">
              {products.length
                ? "No items match."
                : "Nothing is on sale at the counter yet. Turn on “Sold at the counter” for products in the catalogue."}
            </p>
          )}
        </div>
      </section>

      {/* Bill */}
      <section
        aria-label="Current bill"
        className="flex min-h-0 flex-col border-t border-stone-200 bg-white lg:border-t-0 lg:border-l"
      >
        <div className="flex items-center gap-2 border-b border-stone-200 px-3 py-2">
          <h2 className="font-semibold">
            {cart.holdLabel ? `Bill: ${cart.holdLabel}` : "New bill"}
          </h2>
          <button
            type="button"
            className="btn-ghost ml-auto px-2 py-1 text-sm"
            onClick={() => setPanel("held")}
            data-testid="held-button"
          >
            Held bills ({held.length})
          </button>
        </div>
        <div className="space-y-2 border-b border-stone-200 p-3">
          <CustomerPicker
            value={cart.customer}
            onChange={(c) =>
              setCart({
                ...cart,
                customer: c,
                loyaltyPoints: c ? cart.loyaltyPoints : 0,
              })
            }
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {cart.lines.length ? (
            <ul className="divide-y divide-stone-100" data-testid="cart-lines">
              {cart.lines.map((l, i) => {
                const ql = q?.lines[i];
                return (
                  <li
                    key={l.key}
                    className="flex items-center gap-2 px-3 py-2"
                    data-testid="cart-line"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.name}</p>
                      <p className="truncate text-xs text-stone-500">
                        {l.variantName}
                        {l.addons.length
                          ? ` + ${l.addons.map((a) => `${a.name}${a.quantity > 1 ? ` ×${a.quantity}` : ""}`).join(", ")}`
                          : ""}
                      </p>
                    </div>
                    <div
                      className="flex items-center"
                      role="group"
                      aria-label={`Quantity of ${l.name}`}
                    >
                      <button
                        type="button"
                        className="btn-outline size-8 p-0"
                        aria-label="One less"
                        onClick={() => setQty(l.key, l.quantity - 1)}
                      >
                        −
                      </button>
                      <span
                        className="w-8 text-center text-sm tabular-nums"
                        data-testid="line-qty"
                      >
                        {l.quantity}
                      </span>
                      <button
                        type="button"
                        className="btn-outline size-8 p-0"
                        aria-label="One more"
                        onClick={() => setQty(l.key, l.quantity + 1)}
                      >
                        +
                      </button>
                    </div>
                    <span className="w-20 text-right text-sm tabular-nums">
                      {ql
                        ? formatINR(ql.lineTotal)
                        : formatINR(
                            ((toPaise(l.price) +
                              l.addons.reduce(
                                (s, a) => s + toPaise(a.price) * a.quantity,
                                0,
                              )) *
                              l.quantity) /
                              100,
                          )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="p-8 text-center text-sm text-stone-500">
              Tap an item or scan a barcode to start a bill.
            </p>
          )}
        </div>
        <BillFooter
          boot={boot}
          cart={cart}
          setCart={setCart}
          quote={q}
          quoteError={quoteError}
          loading={quote.isFetching}
          onPay={() => setPaying(true)}
          onHold={() => setPanel("hold")}
        />
      </section>

      {picking ? (
        <Picker
          product={picking.product}
          initialVariant={picking.variantId}
          onClose={() => setPicking(null)}
          onAdd={(variantId, addons, qty) => (
            setCart(addLine(cart, picking.product, variantId, addons, qty)),
            setPicking(null)
          )}
        />
      ) : null}
      {paying && q ? (
        <PayModal
          cart={cart}
          sessionId={session.id}
          total={q.totals.total}
          onClose={() => setPaying(false)}
          onPaid={paid}
        />
      ) : null}
      {panel === "hold" ? (
        <HoldModal
          cart={cart}
          sessionId={session.id}
          onClose={() => setPanel(null)}
          onHeld={() => {
            setCart(emptyCart());
            setPanel(null);
            void qc.invalidateQueries({ queryKey: ["pos-held"] });
          }}
        />
      ) : null}
      {panel === "held" ? (
        <HeldModal
          held={held}
          busy={cart.lines.length > 0}
          onClose={() => setPanel(null)}
          onRecall={(sale) => {
            const { cart: c, missing } = cartFromSale(sale, products);
            setCart(c);
            setNotice(
              missing.length
                ? `Not on the counter menu any more, left off the bill: ${missing.join(", ")}`
                : null,
            );
            setPanel(null);
          }}
          onDiscarded={() => qc.invalidateQueries({ queryKey: ["pos-held"] })}
        />
      ) : null}
      <ReceiptModal
        saleId={receiptFor}
        onClose={() => (setReceiptFor(null), searchRef.current?.focus())}
      >
        <button
          type="button"
          className="btn-outline"
          onClick={() => (setReceiptFor(null), searchRef.current?.focus())}
        >
          New bill
        </button>
      </ReceiptModal>
    </div>
  );
}

function BillFooter({
  boot,
  cart,
  setCart,
  quote,
  quoteError,
  loading,
  onPay,
  onHold,
}: {
  boot: PosBootstrap;
  cart: Cart;
  setCart: (c: Cart) => void;
  quote: Awaited<ReturnType<typeof pos.quote>> | undefined;
  quoteError: ApiError | null;
  loading: boolean;
  onPay: () => void;
  onHold: () => void;
}) {
  const [coupon, setCoupon] = useState(cart.couponCode);
  const [discountOpen, setDiscountOpen] = useState(false);
  useEffect(() => setCoupon(cart.couponCode), [cart.couponCode]);
  const t = quote?.totals;
  const couponProblem =
    quoteError &&
    (quoteError.code === "COUPON_INVALID" ||
      quoteError.code === "COUPON_NOT_APPLICABLE");
  const balance =
    cart.customer?.loyaltyBalance ?? quote?.customer?.loyaltyBalance ?? 0;
  const empty = !cart.lines.length;
  return (
    <div className="space-y-2 border-t border-stone-200 p-3">
      <div className="flex gap-2">
        <form
          className="flex flex-1 gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            setCart({ ...cart, couponCode: coupon.trim().toUpperCase() });
          }}
        >
          <label htmlFor="pos-coupon" className="sr-only">
            Coupon code
          </label>
          <input
            id="pos-coupon"
            className="input py-1.5 uppercase"
            placeholder="Coupon"
            value={coupon}
            onChange={(e) => setCoupon(e.target.value)}
            disabled={empty}
          />
          {cart.couponCode ? (
            <button
              type="button"
              className="btn-ghost px-2"
              onClick={() => setCart({ ...cart, couponCode: "" })}
            >
              Remove
            </button>
          ) : (
            <button
              type="submit"
              className="btn-outline px-2"
              disabled={empty || !coupon.trim()}
            >
              Apply
            </button>
          )}
        </form>
        {boot.can.discount ? (
          <button
            type="button"
            className="btn-outline px-2"
            disabled={empty}
            onClick={() => setDiscountOpen(true)}
          >
            {cart.manualDiscount ? "Edit discount" : "Discount"}
          </button>
        ) : null}
      </div>
      {cart.customer && balance > 0 ? (
        <label className="flex items-center gap-2 text-sm">
          <span className="text-stone-600">Use points (of {balance})</span>
          <input
            className="input w-24 py-1"
            inputMode="numeric"
            value={cart.loyaltyPoints || ""}
            placeholder="0"
            onChange={(e) =>
              setCart({
                ...cart,
                loyaltyPoints: Math.min(
                  balance,
                  Number(e.target.value.replace(/\D/g, "")) || 0,
                ),
              })
            }
          />
        </label>
      ) : null}
      {quoteError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          <span className="flex-1">{quoteError.message}</span>
          {couponProblem ? (
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => setCart({ ...cart, couponCode: "" })}
            >
              Remove coupon
            </button>
          ) : cart.manualDiscount && quoteError.code === "APPROVAL_REQUIRED" ? (
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => setCart({ ...cart, manualDiscount: null })}
            >
              Remove discount
            </button>
          ) : null}
        </div>
      ) : null}
      <dl className="space-y-0.5 text-sm" aria-busy={loading}>
        <div className="flex justify-between">
          <dt className="text-stone-600">Items</dt>
          <dd className="tabular-nums">{t ? formatINR(t.subtotal) : "—"}</dd>
        </div>
        {t && Number(t.couponDiscount) ? (
          <div className="flex justify-between text-green-800">
            <dt>Coupon {quote?.coupon}</dt>
            <dd className="tabular-nums">− {formatINR(t.couponDiscount)}</dd>
          </div>
        ) : null}
        {t && Number(t.manualDiscount) ? (
          <div className="flex justify-between text-green-800">
            <dt>
              Discount{" "}
              <button
                type="button"
                className="text-xs underline"
                onClick={() => setCart({ ...cart, manualDiscount: null })}
              >
                remove
              </button>
            </dt>
            <dd className="tabular-nums">− {formatINR(t.manualDiscount)}</dd>
          </div>
        ) : null}
        {t && Number(t.loyaltyDiscount) ? (
          <div className="flex justify-between text-green-800">
            <dt>Points ({quote?.loyalty.redeemed})</dt>
            <dd className="tabular-nums">− {formatINR(t.loyaltyDiscount)}</dd>
          </div>
        ) : null}
        {t && (Number(t.tax) || Number(t.roundOff)) ? (
          <div className="flex justify-between text-xs text-stone-500">
            <dt>
              {Number(t.tax)
                ? `Incl. CGST ${formatINR(t.cgst)} + SGST ${formatINR(t.sgst)}`
                : ""}
            </dt>
            <dd className="tabular-nums">
              {Number(t.roundOff) ? `Round off ${formatINR(t.roundOff)}` : ""}
            </dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between pt-1">
          <dt className="font-semibold">Total</dt>
          <dd
            className="text-2xl font-bold tabular-nums"
            data-testid="bill-total"
          >
            {t ? formatINR(t.total) : "₹0"}
          </dd>
        </div>
        {quote?.loyalty.willEarn ? (
          <p className="text-right text-xs text-stone-500">
            Earns {quote.loyalty.willEarn} points
          </p>
        ) : null}
      </dl>
      <div className="grid grid-cols-[auto_auto_1fr] gap-2">
        <button
          type="button"
          className="btn-outline"
          disabled={empty}
          onClick={() => setCart(emptyCart())}
        >
          Clear
        </button>
        <button
          type="button"
          className="btn-outline"
          disabled={empty}
          onClick={onHold}
        >
          Hold
        </button>
        <button
          type="button"
          className="btn-primary py-3 text-base"
          disabled={empty || !quote || !!quoteError}
          onClick={onPay}
        >
          Pay {t ? formatINR(t.total) : ""}
        </button>
      </div>
      {discountOpen ? (
        <DiscountModal
          cart={cart}
          onClose={() => setDiscountOpen(false)}
          onSave={(d) => (
            setCart({ ...cart, manualDiscount: d }),
            setDiscountOpen(false)
          )}
        />
      ) : null}
    </div>
  );
}

function Picker({
  product,
  initialVariant,
  onClose,
  onAdd,
}: {
  product: PosProduct;
  initialVariant?: string;
  onClose: () => void;
  onAdd: (variantId: string, addons: CartAddon[], qty: number) => void;
}) {
  const [variantId, setVariantId] = useState(
    initialVariant ?? product.variants[0]!.id,
  );
  const [addons, setAddons] = useState<Record<string, number>>({});
  const [qty, setQty] = useState(1);
  const groups = [
    ...new Set(product.addons.map((a) => a.groupName ?? "Add-ons")),
  ];
  return (
    <Modal open title={product.name} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onAdd(
            variantId,
            product.addons
              .filter((a) => addons[a.id])
              .map((a) => ({
                addonId: a.id,
                name: a.name,
                price: a.price,
                quantity: addons[a.id]!,
              })),
            qty,
          );
        }}
      >
        {product.variants.length > 1 ? (
          <fieldset>
            <legend className="label">Size</legend>
            <div className="grid grid-cols-2 gap-2">
              {product.variants.map((v) => (
                <label
                  key={v.id}
                  className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 text-sm ${variantId === v.id ? "border-brand-400 bg-brand-50" : "border-stone-300"}`}
                >
                  <span>
                    <input
                      type="radio"
                      className="sr-only"
                      name="variant"
                      checked={variantId === v.id}
                      onChange={() => setVariantId(v.id)}
                    />
                    {v.name}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatINR(v.price)}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {groups.map((g) => (
          <fieldset key={g}>
            <legend className="label">{g}</legend>
            <div className="space-y-1">
              {product.addons
                .filter((a) => (a.groupName ?? "Add-ons") === g)
                .map((a) => (
                  <div key={a.id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">
                      {a.name}{" "}
                      <span className="text-stone-500">
                        +{formatINR(a.price)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn-outline size-8 p-0"
                      aria-label={`Less ${a.name}`}
                      disabled={!addons[a.id]}
                      onClick={() =>
                        setAddons({
                          ...addons,
                          [a.id]: (addons[a.id] ?? 0) - 1,
                        })
                      }
                    >
                      −
                    </button>
                    <span className="w-6 text-center tabular-nums">
                      {addons[a.id] ?? 0}
                    </span>
                    <button
                      type="button"
                      className="btn-outline size-8 p-0"
                      aria-label={`More ${a.name}`}
                      disabled={(addons[a.id] ?? 0) >= a.maxQuantity}
                      onClick={() =>
                        setAddons({
                          ...addons,
                          [a.id]: (addons[a.id] ?? 0) + 1,
                        })
                      }
                    >
                      +
                    </button>
                  </div>
                ))}
            </div>
          </fieldset>
        ))}
        <div className="flex items-center gap-2">
          <span className="label mb-0 flex-1">Quantity</span>
          <button
            type="button"
            className="btn-outline size-9 p-0"
            aria-label="One less"
            disabled={qty <= 1}
            onClick={() => setQty(qty - 1)}
          >
            −
          </button>
          <span className="w-8 text-center tabular-nums">{qty}</span>
          <button
            type="button"
            className="btn-outline size-9 p-0"
            aria-label="One more"
            onClick={() => setQty(qty + 1)}
          >
            +
          </button>
        </div>
        <button type="submit" className="btn-primary w-full py-3" autoFocus>
          Add to bill
        </button>
      </form>
    </Modal>
  );
}

function DiscountModal({
  cart,
  onClose,
  onSave,
}: {
  cart: Cart;
  onClose: () => void;
  onSave: (d: Cart["manualDiscount"]) => void;
}) {
  const [d, setD] = useState(
    cart.manualDiscount ?? { type: "PERCENT" as const, value: "", reason: "" },
  );
  const [error, setError] = useState<string>();
  return (
    <Modal open title="Discount on this bill" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(d.value);
          if (!(n > 0)) return setError("Enter the discount");
          if (d.type === "PERCENT" && n > 100)
            return setError("A percentage can't be more than 100");
          if (d.reason.trim().length < 3)
            return setError(
              "Say why (for example: staff, regular customer, damaged box)",
            );
          onSave({
            type: d.type,
            value: n.toFixed(2),
            reason: d.reason.trim(),
          });
        }}
      >
        <div
          className="flex gap-2"
          role="radiogroup"
          aria-label="Discount type"
        >
          {(["PERCENT", "AMOUNT"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={d.type === t}
              className={d.type === t ? "btn-primary" : "btn-outline"}
              onClick={() => setD({ ...d, type: t })}
            >
              {t === "PERCENT" ? "Percent (%)" : "Amount (₹)"}
            </button>
          ))}
        </div>
        <label className="block">
          <span className="label">
            {d.type === "PERCENT" ? "Percent off" : "Rupees off"}
          </span>
          <input
            className="input"
            inputMode="decimal"
            value={d.value}
            autoFocus
            onChange={(e) =>
              setD({ ...d, value: e.target.value.replace(/[^\d.]/g, "") })
            }
          />
        </label>
        <label className="block">
          <span className="label">Reason</span>
          <input
            className="input"
            value={d.reason}
            onChange={(e) => setD({ ...d, reason: e.target.value })}
          />
        </label>
        <FormError message={error} />
        <div className="flex gap-2">
          <button type="submit" className="btn-primary">
            Apply discount
          </button>
          {cart.manualDiscount ? (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => onSave(null)}
            >
              Remove discount
            </button>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}

function HoldModal({
  cart,
  sessionId,
  onClose,
  onHeld,
}: {
  cart: Cart;
  sessionId: string;
  onClose: () => void;
  onHeld: () => void;
}) {
  const [label, setLabel] = useState(cart.holdLabel ?? "");
  const [key] = useState(newIdempotencyKey);
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () =>
      pos.sales.create(
        {
          ...cartBody(cart),
          sessionId,
          hold: { label: label.trim() },
          ...(cart.heldId ? { resumeHeldId: cart.heldId } : {}),
        },
        key,
      ),
    onSuccess: onHeld,
    onError: (e) => setErrors(apiErrors(e)),
  });
  return (
    <Modal open title="Hold this bill" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!label.trim())
            return setErrors({
              _: "Give the bill a name so you can find it again",
            });
          m.mutate();
        }}
      >
        <label className="block">
          <span className="label">Name for this bill</span>
          <input
            className="input"
            value={label}
            maxLength={40}
            autoFocus
            placeholder="Table 4, Mr Sharma, blue shirt"
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <FormError message={errors._ ?? Object.values(errors)[0]} />
        <button type="submit" className="btn-primary" disabled={m.isPending}>
          Hold bill
        </button>
      </form>
    </Modal>
  );
}

function HeldModal({
  held,
  busy,
  onClose,
  onRecall,
  onDiscarded,
}: {
  held: PosSale[];
  busy: boolean;
  onClose: () => void;
  onRecall: (s: PosSale) => void;
  onDiscarded: () => void;
}) {
  const discard = useMutation({
    mutationFn: (id: string) => pos.sales.discard(id),
    onSuccess: onDiscarded,
  });
  return (
    <Modal open title="Bills on hold" onClose={onClose}>
      {busy ? (
        <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Hold or clear the current bill before recalling another.
        </p>
      ) : null}
      <ErrorText error={discard.error} />
      {held.length ? (
        <ul className="divide-y divide-stone-100" data-testid="held-list">
          {held.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2 text-sm">
              <div className="flex-1">
                <p className="font-medium">{s.holdLabel}</p>
                <p className="text-xs text-stone-500">
                  {s.items.length} item{s.items.length === 1 ? "" : "s"} ·{" "}
                  {formatINR(s.totals.total)} · {s.cashier}
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost"
                disabled={discard.isPending}
                onClick={() => discard.mutate(s.id)}
              >
                Discard
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => onRecall(s)}
              >
                Recall
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-stone-500">No bills on hold.</p>
      )}
    </Modal>
  );
}
