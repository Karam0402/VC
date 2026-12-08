import type { ProductListItem } from "@erp/api-client";
import Link from "next/link";
import { foodEmoji, tint } from "@/lib/emoji";
import { DietMark } from "./diet-mark";
import { Price } from "./price";
import { WishlistButton } from "./wishlist-button";

export function ProductCard({ p }: { p: ProductListItem }) {
  return (
    <Link href={`/p/${p.slug}`} className="group card flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-(--shadow-lift)" data-testid="product-card">
      <div className={`relative aspect-square overflow-hidden ${p.imageUrl ? "bg-cream-100" : tint(p.name)}`}>
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={p.name} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-105" />
        ) : (
          <div className="grid size-full place-items-center text-6xl transition duration-300 group-hover:scale-110" aria-hidden>
            {foodEmoji(p.name, p.catalogType)}
          </div>
        )}
        <WishlistButton productId={p.id} productName={p.name} className="absolute right-2 top-2" />
        {p.isCustomCake ? <span className="absolute left-2 top-2 rounded-full bg-choco-500 px-2 py-0.5 text-xs font-medium text-white">Customisable</span> : null}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <div className="flex items-start gap-2">
          <DietMark diet={p.dietType} className="mt-0.5" />
          <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold text-stone-900">{p.name}</h3>
        </div>
        {p.rating.count > 0 ? (
          <p className="text-xs text-stone-500">
            <span className="font-semibold text-veg">★ {p.rating.average.toFixed(1)}</span> ({p.rating.count})
          </p>
        ) : null}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <Price selling={p.priceFrom} mrp={p.variantCount > 1 ? null : p.mrp} from={p.variantCount > 1} />
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-50 text-lg leading-none font-semibold text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
            +
          </span>
        </div>
      </div>
    </Link>
  );
}

export function ProductGrid({ products }: { products: ProductListItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
      {products.map((p) => (
        <ProductCard key={p.id} p={p} />
      ))}
    </div>
  );
}

export function ProductRail({ title, products, href }: { title: string; products: ProductListItem[]; href?: string }) {
  if (!products.length) return null;
  return (
    <section>
      <div className="mb-5 flex items-end justify-between">
        <h2 className="text-2xl font-bold text-stone-900 sm:text-3xl">{title}</h2>
        {href ? (
          <Link href={href} className="inline-flex items-center gap-1 rounded-full border border-stone-200 px-4 py-1.5 text-sm font-semibold text-stone-700 transition hover:border-stone-300 hover:bg-stone-50">
            See all <span aria-hidden>→</span>
          </Link>
        ) : null}
      </div>
      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pt-1 pb-4 [scrollbar-width:none]">
        {products.map((p) => (
          <div key={p.id} className="w-44 shrink-0 snap-start sm:w-56">
            <ProductCard p={p} />
          </div>
        ))}
      </div>
    </section>
  );
}
