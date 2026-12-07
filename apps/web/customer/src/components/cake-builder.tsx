"use client";
import { ApiError, formatPaise, type CakeOption, type CakeOptions, type ProductDetail } from "@erp/api-client";
import { perKgFromVariant, quoteCustomCake, type CakeOptionKind } from "@erp/shared-types";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "./auth-context";
import { errorMessage, useCart } from "./cart";

const STEPS: Array<{ type: CakeOptionKind; title: string; required: boolean }> = [
  { type: "FLAVOUR", title: "Flavour", required: true },
  { type: "WEIGHT", title: "Weight", required: true },
  { type: "EGG_PREFERENCE", title: "Egg or eggless", required: true },
  { type: "SHAPE", title: "Shape", required: true },
  { type: "DESIGN", title: "Design", required: false },
];

function OptionPicker({ options, value, onChange, name }: { options: CakeOption[]; value: string | undefined; onChange: (id: string) => void; name: string }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="radiogroup" aria-label={name}>
      {options.map((o) => {
        const on = o.id === value;
        const extra = Number(o.priceAdjustment);
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.id)} className={`flex items-center gap-2 rounded-xl border p-2 text-left text-sm transition ${on ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-stone-200 hover:border-brand-300"}`}>
            {o.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.imageUrl} alt="" className="size-10 rounded-lg object-cover" />
            ) : null}
            <span className="flex-1">
              <span className="block font-medium">{o.name}</span>
              {o.pricePerKg ? <span className="text-xs text-stone-500">{formatPaise(Number(o.pricePerKg) * 100)}/kg</span> : extra > 0 ? <span className="text-xs text-stone-500">+{formatPaise(extra * 100)}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function CakeBuilder({ options, bases, initialBase }: { options: CakeOptions; bases: ProductDetail[]; initialBase?: string }) {
  const { status } = useAuth();
  const [baseSlug, setBaseSlug] = useState(initialBase && bases.some((b) => b.slug === initialBase) ? initialBase : bases[0]?.slug);
  const [picked, setPicked] = useState<Partial<Record<CakeOptionKind, string>>>(() => {
    const init: Partial<Record<CakeOptionKind, string>> = {};
    const eggless = options.EGG_PREFERENCE?.find((o) => o.value === "EGGLESS");
    if (eggless) init.EGG_PREFERENCE = options.EGG_PREFERENCE?.find((o) => o.value === "EGG")?.id ?? eggless.id;
    if (options.SHAPE?.[0]) init.SHAPE = options.SHAPE[0].id;
    return init;
  });
  const [message, setMessage] = useState("");
  const [instructions, setInstructions] = useState("");
  const [reference, setReference] = useState<{ url: string; storageKey: string } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const { add } = useCart();
  const [added, setAdded] = useState(false);
  const base = bases.find((b) => b.slug === baseSlug);
  const find = (t: CakeOptionKind) => options[t]?.find((o) => o.id === picked[t]);
  const designNeedsImage = /photo|reference/i.test(find("DESIGN")?.name ?? "");

  const quote = useMemo(() => {
    const flavour = find("FLAVOUR");
    const weight = find("WEIGHT");
    if (!flavour || !weight) return null;
    const v = base?.variants.find((x) => x.isDefault) ?? base?.variants[0];
    const fallback = v ? perKgFromVariant(v.sellingPrice, v.weightGrams) : null;
    try {
      return quoteCustomCake({ flavour, weight, eggPreference: find("EGG_PREFERENCE"), shape: find("SHAPE"), design: find("DESIGN") }, fallback);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, base]);

  const missing = STEPS.filter((s) => s.required && options[s.type]?.length && !picked[s.type]).map((s) => s.title);
  const variant = base?.variants.find((x) => x.isDefault) ?? base?.variants[0];

  function addToCart() {
    if (!variant || !picked.FLAVOUR || !picked.WEIGHT) return;
    setAdded(false);
    add.mutate(
      {
        variantId: variant.id,
        quantity: 1,
        cake: {
          flavourId: picked.FLAVOUR,
          weightId: picked.WEIGHT,
          eggPreferenceId: picked.EGG_PREFERENCE,
          shapeId: picked.SHAPE,
          designId: picked.DESIGN,
          messageOnCake: message.trim() || undefined,
          referenceImageUrl: reference?.url,
          instructions: instructions.trim() || undefined,
        },
      },
      { onSuccess: () => setAdded(true) },
    );
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    if (file.size > 5 * 1024 * 1024) return setUploadError("Please choose an image under 5 MB.");
    setUploading(true);
    try {
      setReference(await api.uploads.upload(file, "CAKE_REFERENCE", file.size));
    } catch (e) {
      setUploadError(e instanceof ApiError ? e.message : "Upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  if (!options.FLAVOUR?.length || !options.WEIGHT?.length) {
    return <p className="rounded-xl bg-cream-100 p-6">Custom cakes are not available online right now. Please call the store.</p>;
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="space-y-8">
        {bases.length > 1 ? (
          <section>
            <h2 className="mb-3 font-semibold">Cake type</h2>
            <select className="input max-w-sm" value={baseSlug} onChange={(e) => setBaseSlug(e.target.value)} aria-label="Cake type">
              {bases.map((b) => (
                <option key={b.slug} value={b.slug}>
                  {b.name}
                </option>
              ))}
            </select>
          </section>
        ) : null}
        {STEPS.map((s, i) =>
          options[s.type]?.length ? (
            <section key={s.type}>
              <h2 className="mb-3 font-semibold">
                {i + 1}. {s.title}
                {!s.required ? <span className="ml-2 text-sm font-normal text-stone-500">optional</span> : null}
              </h2>
              <OptionPicker name={s.title} options={options[s.type]!} value={picked[s.type]} onChange={(id) => setPicked({ ...picked, [s.type]: picked[s.type] === id && !s.required ? undefined : id })} />
            </section>
          ) : null,
        )}
        <section className="space-y-4">
          <h2 className="font-semibold">{STEPS.length + 1}. Personal touch</h2>
          <div>
            <label className="label" htmlFor="msg">
              Message on cake
            </label>
            <input id="msg" className="input" maxLength={80} placeholder="Happy Birthday Riya!" value={message} onChange={(e) => setMessage(e.target.value)} />
            <p className="mt-1 text-xs text-stone-500">{80 - message.length} characters left</p>
          </div>
          <div>
            <label className="label" htmlFor="ref">
              Reference or photo {designNeedsImage ? <span className="text-brand-700">(needed for this design)</span> : <span className="text-stone-500">(optional)</span>}
            </label>
            {status === "signedIn" ? (
              <input id="ref" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" disabled={uploading} onChange={(e) => onFile(e.target.files?.[0])} />
            ) : (
              <p className="text-sm text-stone-600">
                <a className="font-medium text-brand-700 underline" href="/login?next=/cakes/custom">
                  Sign in
                </a>{" "}
                to upload a photo.
              </p>
            )}
            {uploading ? <p className="mt-1 text-sm text-stone-500">Uploading…</p> : null}
            {uploadError ? <p className="mt-1 text-sm text-red-700" role="alert">{uploadError}</p> : null}
            {reference ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={reference.url} alt="Your reference" className="mt-2 size-24 rounded-lg object-cover" />
            ) : null}
          </div>
          <div>
            <label className="label" htmlFor="notes">
              Instructions for the baker
            </label>
            <textarea id="notes" className="input min-h-24" maxLength={500} placeholder="Colours, theme, candles…" value={instructions} onChange={(e) => setInstructions(e.target.value)} />
          </div>
        </section>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="card space-y-3 p-5" data-testid="cake-summary">
          <h2 className="font-display text-lg font-semibold text-choco-700">Your cake</h2>
          <dl className="space-y-1 text-sm">
            {STEPS.map((s) => (
              <div key={s.type} className="flex justify-between gap-3">
                <dt className="text-stone-500">{s.title}</dt>
                <dd className="text-right font-medium">{find(s.type)?.name ?? "—"}</dd>
              </div>
            ))}
            {message ? (
              <div className="flex justify-between gap-3">
                <dt className="text-stone-500">Message</dt>
                <dd className="text-right font-medium">&ldquo;{message}&rdquo;</dd>
              </div>
            ) : null}
          </dl>
          {quote ? (
            <div className="space-y-1 border-t border-stone-200 pt-3 text-sm">
              <div className="flex justify-between">
                <span>
                  Cake ({quote.weightKg} kg × {formatPaise(quote.ratePerKg)}/kg)
                </span>
                <span>{formatPaise(quote.base)}</span>
              </div>
              {quote.extras.map((e) => (
                <div key={e.optionId} className="flex justify-between text-stone-600">
                  <span>{e.name}</span>
                  <span>+{formatPaise(e.charge)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 text-lg font-bold" data-testid="cake-total">
                <span>Total</span>
                <span>{formatPaise(quote.total)}</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-stone-500">Pick a flavour and weight to see the price.</p>
          )}
          {missing.length ? <p className="text-xs text-stone-500">Still to choose: {missing.join(", ")}</p> : null}
          <button type="button" className="btn-primary w-full" data-testid="cake-add" disabled={!quote || missing.length > 0 || !variant || add.isPending || (designNeedsImage && !reference)} onClick={addToCart}>
            {add.isPending ? "Adding…" : "Add to cart"}
          </button>
          {designNeedsImage && !reference ? <p className="text-xs text-stone-500">Upload a photo for this design first.</p> : null}
          {added ? (
            <p className="rounded-lg bg-veg/10 p-3 text-sm text-veg" role="status">
              Your cake is in the cart.{" "}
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
          {base?.advanceOrderHours ? <p className="text-xs text-stone-500">Custom cakes need {base.advanceOrderHours} hours notice.</p> : null}
        </div>
      </aside>
    </div>
  );
}
