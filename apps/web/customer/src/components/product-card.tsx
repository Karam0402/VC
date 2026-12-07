import type { ProductListItem } from "@erp/api-client";
import Link from "next/link";
import { DietMark } from "./diet-mark";
import { Price } from "./price";
import { WishlistButton } from "./wishlist-button";

export function ProductCard({ p }: { p: ProductListItem }) {
  return (
    <Link href={`/p/${p.slug}`} className="group card flex flex-col overflow-hidden transition hover:shadow-md" data-testid="product-card">
      <div className="relative aspect-square overflow-hidden bg-cream-100">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt={p.name} loading="lazy" className="size-full object-cover transition duration-300 group-hover:scale-105" />
        ) : (
          <div className="grid size-full place-items-center text-4xl" aria-hidden>
            {p.catalogType === "BAKERY" ? "🎂" : "🍽️"}
          </div>
        )}
        <WishlistButton productId={p.id} productName={p.name} className="absolute right-2 top-2" />
        {p.isCustomCake ? <span className="absolute left-2 top-2 rounded-full bg-choco-500 px-2 py-0.5 text-xs font-medium text-white">Customisable</span> : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <div className="flex items-start gap-2">
          <DietMark diet={p.dietType} className="mt-0.5" />
          <h3 className="line-clamp-2 text-sm font-medium leading-snug">{p.name}</h3>
        </div>
        {p.rating.count > 0 ? (
          <p className="text-xs text-stone-500">
            <span className="font-semibold text-veg">★ {p.rating.average.toFixed(1)}</span> ({p.rating.count})
          </p>
        ) : null}
        <div className="mt-auto pt-1">
          <Price selling={p.priceFrom} mrp={p.variantCount > 1 ? null : p.mrp} from={p.variantCount > 1} />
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
    <section className="space-y-3">
      <div className="flex items-end justify-between">
        <h2 className="font-display text-xl font-semibold text-choco-700 sm:text-2xl">{title}</h2>
        {href ? (
          <Link href={href} className="text-sm font-medium text-brand-600 hover:underline">
            See all
          </Link>
        ) : null}
      </div>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
        {products.map((p) => (
          <div key={p.id} className="w-40 shrink-0 snap-start sm:w-48">
            <ProductCard p={p} />
          </div>
        ))}
      </div>
    </section>
  );
}
