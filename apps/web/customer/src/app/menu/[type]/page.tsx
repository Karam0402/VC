import type { CatalogType, CategoryNode } from "@erp/api-client";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductListing, queryFrom, type SearchParams } from "@/components/product-listing";
import { serverApi } from "@/lib/server-api";

const TYPES: Record<string, { type: CatalogType; title: string; blurb: string }> = {
  bakery: { type: "BAKERY", title: "Bakery", blurb: "Cakes, pastries, cookies, breads and more." },
  food: { type: "FOOD", title: "Kitchen", blurb: "Snacks, meals and drinks, made fresh to order." },
};

type Props = { params: Promise<{ type: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = TYPES[(await params).type];
  return t ? { title: `${t.title} menu`, description: t.blurb } : {};
}

export default async function MenuPage({ params, searchParams }: Props) {
  const { type } = await params;
  const t = TYPES[type];
  if (!t) notFound();
  const sp = await searchParams;
  const categories: CategoryNode[] = await serverApi.catalog.categories(t.type);
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-3xl font-bold text-choco-700">{t.title}</h1>
        <p className="text-stone-600">{t.blurb}</p>
      </header>
      {categories.length ? (
        <nav aria-label="Categories" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {categories.map((c) => (
            <Link key={c.id} href={`/c/${c.slug}`} className="chip shrink-0 border-stone-300 hover:border-brand-400">
              {c.name}
              <span className="ml-1 text-xs text-stone-400">{c.productCount}</span>
            </Link>
          ))}
        </nav>
      ) : null}
      <ProductListing query={queryFrom(sp, { catalogType: t.type })} basePath={`/menu/${type}`} searchParams={sp} />
    </div>
  );
}
