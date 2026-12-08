import { formatINR, type Banner, type HomeCategory, type Offer } from "@erp/api-client";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProductRail } from "@/components/product-card";
import { foodEmoji, tint } from "@/lib/emoji";
import { bannerHref } from "@/lib/links";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

function Hero({ banners }: { banners: Banner[] }) {
  if (!banners.length) {
    const tiles = [
      { e: "🎂", t: "Celebration cakes", s: "Made to order", c: "bg-rose-50" },
      { e: "🥐", t: "Fresh bakes", s: "Out of the oven daily", c: "bg-amber-50" },
      { e: "🍕", t: "Hot kitchen", s: "Pizza, pasta, momos", c: "bg-orange-50" },
      { e: "🍪", t: "Cookies & more", s: "Perfect for gifting", c: "bg-lime-50" },
    ];
    return (
      <section className="pt-6 pb-4 sm:pt-10">
        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
              <span aria-hidden className="size-1.5 rounded-full bg-brand-500" />
              Cakes · Bakes · Hot meals
            </p>
            <h1 className="mt-5 text-4xl leading-[1.08] font-extrabold text-stone-900 sm:text-6xl">
              Baked <span className="marker">fresh</span>,<br />every single day
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-relaxed text-stone-600">Order celebration cakes, pastries and hot meals for delivery or pickup. Made by hand, from our kitchen to your table.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/cakes/custom" className="btn-primary h-12 rounded-full px-7 text-[15px]">
                Design your cake
              </Link>
              <Link href="/menu/food" className="btn-outline h-12 rounded-full px-7 text-[15px]">
                Browse the menu
              </Link>
            </div>
            <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
              {[
                ["Same day", "delivery & pickup"],
                ["Veg & eggless", "clearly marked"],
                ["UPI · Card · COD", "easy payment"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xl font-bold text-stone-900">{k}</dt>
                  <dd className="text-sm text-stone-500">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="grid grid-cols-2 gap-4" aria-hidden>
            {tiles.map((x, i) => (
              <div key={x.t} className={`card flex flex-col justify-between p-6 shadow-(--shadow-lift) ${i % 2 ? "translate-y-6" : ""}`}>
                <span className={`grid size-16 place-items-center rounded-2xl text-4xl ${x.c}`}>{x.e}</span>
                <div className="mt-8">
                  <p className="font-semibold text-stone-900">{x.t}</p>
                  <p className="text-sm text-stone-500">{x.s}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Offers" className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 [scrollbar-width:none]">
      {banners.map((b) => {
        const href = bannerHref(b);
        const body = (
          <div className="relative aspect-[21/9] w-[88vw] shrink-0 snap-center overflow-hidden rounded-2xl bg-cream-200 sm:w-[720px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={b.imageUrl} alt={b.title} className="size-full object-cover" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-5 text-white">
              <p className="font-display text-xl font-semibold sm:text-2xl">{b.title}</p>
              {b.subtitle ? <p className="text-sm text-white/90">{b.subtitle}</p> : null}
            </div>
          </div>
        );
        return href ? (
          <Link key={b.id} href={href}>
            {body}
          </Link>
        ) : (
          <div key={b.id}>{body}</div>
        );
      })}
    </section>
  );
}

function SectionTitle({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        {eyebrow ? <p className="mb-1 text-xs font-semibold tracking-[0.1em] text-brand-600 uppercase">{eyebrow}</p> : null}
        <h2 className="text-2xl font-bold text-stone-900 sm:text-3xl">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function CategoryRow({ title, eyebrow, items }: { title: string; eyebrow: string; items: HomeCategory[] }) {
  if (!items.length) return null;
  return (
    <section>
      <SectionTitle eyebrow={eyebrow} title={title} />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 sm:gap-4 md:grid-cols-6 lg:grid-cols-8">
        {items.map((c) => (
          <Link key={c.id} href={`/c/${c.slug}`} className="group card flex flex-col items-center gap-3 p-4 text-center transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-(--shadow-lift)">
            <span className={`grid size-16 place-items-center overflow-hidden rounded-2xl ${tint(c.name)}`}>
              {c.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" className="size-full object-cover" />
              ) : (
                <span className="text-3xl transition group-hover:scale-110" aria-hidden>
                  {foodEmoji(c.name, c.catalogType)}
                </span>
              )}
            </span>
            <span className="line-clamp-2 text-sm font-medium text-stone-800">{c.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Promises() {
  const items = [
    ["🧑‍🍳", "Made fresh to order", "Nothing sits on a shelf overnight."],
    ["🛵", "Fast local delivery", "Hot food and cakes, on time."],
    ["🥚", "Clear diet marks", "Veg, egg and non-veg on every item."],
    ["🔒", "Secure payments", "UPI, cards or cash on delivery."],
  ];
  return (
    <section className="grid gap-4 rounded-3xl bg-stone-50 p-6 sm:grid-cols-2 sm:p-8 lg:grid-cols-4">
      {items.map(([e, t, s]) => (
        <div key={t} className="flex items-start gap-4">
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-xl bg-white text-2xl shadow-(--shadow-card)">
            {e}
          </span>
          <div>
            <p className="font-semibold text-stone-900">{t}</p>
            <p className="mt-0.5 text-sm text-stone-500">{s}</p>
          </div>
        </div>
      ))}
    </section>
  );
}

function Offers({ offers }: { offers: Offer[] }) {
  if (!offers.length) return null;
  return (
    <section className="space-y-3">
      <SectionTitle eyebrow="Save more" title="Offers for you" />
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
        {offers.map((o) => (
          <div key={o.code} className="w-64 shrink-0 rounded-xl border border-dashed border-brand-300 bg-brand-50 p-4">
            <p className="font-semibold text-brand-700">{o.title}</p>
            <p className="mt-1 text-sm text-stone-600">
              {o.discountType === "PERCENTAGE" ? `${Number(o.discountValue)}% off` : `${formatINR(o.discountValue)} off`}
              {Number(o.minOrderValue) > 0 ? ` on orders above ${formatINR(o.minOrderValue)}` : ""}
            </p>
            <p className="mt-3 inline-block rounded bg-white px-2 py-1 font-mono text-sm font-semibold tracking-wider">{o.code}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export default async function HomePage() {
  const home = await serverApi.catalog.home();
  const empty = !home.featured.length && !home.bestSellers.length && !home.newArrivals.length && !home.categories.bakery.length && !home.categories.food.length;
  return (
    <div className="space-y-16">
      <Hero banners={home.banners.hero} />
      <Promises />
      <CategoryRow eyebrow="From the oven" title="Bakery" items={home.categories.bakery} />
      <CategoryRow eyebrow="From the kitchen" title="Kitchen" items={home.categories.food} />
      <Offers offers={home.festivalOffers} />
      <ProductRail title="Featured" products={home.featured} href="/search?featured=true" />
      <ProductRail title="Best sellers" products={home.bestSellers} href="/search?sort=popular" />
      <ProductRail title="Recommended for you" products={home.recommended} href="/search?recommended=true" />
      <ProductRail title="Top rated" products={home.popular} href="/search?sort=rating" />
      <ProductRail title="New arrivals" products={home.newArrivals} href="/search?sort=new" />
      {empty ? <p className="rounded-xl bg-cream-100 p-6 text-center text-stone-600">Our menu is being set up. Please check back soon.</p> : null}
    </div>
  );
}
