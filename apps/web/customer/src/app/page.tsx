import { formatINR, type Banner, type HomeCategory, type Offer } from "@erp/api-client";
import Link from "next/link";
import { ProductRail } from "@/components/product-card";
import { bannerHref } from "@/lib/links";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

function Hero({ banners }: { banners: Banner[] }) {
  if (!banners.length) {
    return (
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-500 to-choco-500 px-6 py-12 text-white sm:px-12">
        <h1 className="font-display text-3xl font-bold sm:text-5xl">Baked fresh, every day</h1>
        <p className="mt-3 max-w-lg text-white/90">Order celebration cakes, pastries and hot meals for delivery or pickup.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/cakes/custom" className="btn bg-white text-brand-700 hover:bg-cream-100">
            Design your cake
          </Link>
          <Link href="/menu/food" className="btn border border-white/60 text-white hover:bg-white/10">
            Browse the menu
          </Link>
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

function CategoryRow({ title, items }: { title: string; items: HomeCategory[] }) {
  if (!items.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold text-choco-700 sm:text-2xl">{title}</h2>
      <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {items.map((c) => (
          <Link key={c.id} href={`/c/${c.slug}`} className="group flex w-20 shrink-0 flex-col items-center gap-2 text-center sm:w-24">
            <span className="grid size-20 place-items-center overflow-hidden rounded-full bg-cream-200 ring-2 ring-transparent transition group-hover:ring-brand-300 sm:size-24">
              {c.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" className="size-full object-cover" />
              ) : (
                <span className="text-3xl" aria-hidden>
                  {c.catalogType === "BAKERY" ? "🧁" : "🍛"}
                </span>
              )}
            </span>
            <span className="line-clamp-2 text-xs font-medium sm:text-sm">{c.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function Offers({ offers }: { offers: Offer[] }) {
  if (!offers.length) return null;
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold text-choco-700 sm:text-2xl">Offers for you</h2>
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
    <div className="space-y-10">
      <Hero banners={home.banners.hero} />
      <CategoryRow title="Bakery" items={home.categories.bakery} />
      <CategoryRow title="Kitchen" items={home.categories.food} />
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
