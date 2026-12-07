import { DIET_LABEL } from "@erp/api-client";
import type { Metadata } from "next";
import Link from "next/link";
import { DietMark } from "@/components/diet-mark";
import { Gallery } from "@/components/gallery";
import { ProductOptions } from "@/components/product-options";
import { Reviews } from "@/components/reviews";
import { TrackView } from "@/components/track-view";
import { WishlistButton } from "@/components/wishlist-button";
import { orNotFound, serverApi } from "@/lib/server-api";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await orNotFound(serverApi.catalog.product((await params).slug));
  const description = p.metaDescription ?? p.shortDescription ?? undefined;
  return {
    title: p.metaTitle ?? p.name,
    description,
    alternates: { canonical: `/p/${p.slug}` },
    openGraph: { title: p.name, description, images: p.images.slice(0, 1).map((i) => i.url) },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const p = await orNotFound(serverApi.catalog.product(slug));
  const reviews = await serverApi.catalog.reviews(p.id);
  const def = p.variants.find((v) => v.isDefault) ?? p.variants[0];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.shortDescription ?? undefined,
    image: p.images.map((i) => i.url),
    sku: def?.sku,
    category: p.category.name,
    ...(p.rating.count ? { aggregateRating: { "@type": "AggregateRating", ratingValue: p.rating.average, reviewCount: p.rating.count } } : {}),
    ...(def ? { offers: { "@type": "Offer", priceCurrency: "INR", price: def.sellingPrice, availability: p.availability.available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" } } : {}),
  };
  return (
    <article className="space-y-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <TrackView slug={p.slug} />
      <div className="grid gap-8 md:grid-cols-2">
        <Gallery images={p.images} name={p.name} fallback={p.catalogType === "BAKERY" ? "🎂" : "🍽️"} />
        <div className="space-y-5">
          <nav aria-label="Breadcrumb" className="text-sm text-stone-500">
            <Link href={`/c/${p.category.slug}`} className="hover:underline">
              {p.category.name}
            </Link>
          </nav>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-bold text-choco-700">{p.name}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-3 text-sm text-stone-600">
                <span className="inline-flex items-center gap-1.5">
                  <DietMark diet={p.dietType} /> {DIET_LABEL[p.dietType]}
                </span>
                {p.rating.count ? (
                  <a href="#reviews-h" className="font-semibold text-veg">
                    ★ {p.rating.average.toFixed(1)} <span className="font-normal text-stone-500">({p.rating.count})</span>
                  </a>
                ) : null}
                {p.prepTimeMinutes ? <span>Ready in about {p.prepTimeMinutes} min</span> : null}
              </p>
            </div>
            <WishlistButton productId={p.id} productName={p.name} />
          </div>
          {p.shortDescription ? <p className="text-stone-700">{p.shortDescription}</p> : null}
          <ProductOptions product={p} />
          {p.description ? (
            <div className="border-t border-stone-200 pt-5">
              <h2 className="mb-2 font-semibold">About this item</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-stone-700">{p.description}</p>
            </div>
          ) : null}
        </div>
      </div>
      <Reviews reviews={reviews.data} distribution={reviews.meta.distribution} average={p.rating.average} count={p.rating.count} />
    </article>
  );
}
