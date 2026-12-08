import type { Metadata } from "next";
import Link from "next/link";
import { ProductListing, queryFrom, type SearchParams } from "@/components/product-listing";
import { orNotFound, serverApi } from "@/lib/server-api";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await orNotFound(serverApi.catalog.category((await params).slug));
  return { title: c.name, description: c.description ?? `Order ${c.name.toLowerCase()} online.` };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const c = await orNotFound(serverApi.catalog.category(slug));
  const menu = c.catalogType === "BAKERY" ? "bakery" : "food";
  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-stone-500">
        <Link href={`/menu/${menu}`} className="hover:underline">
          {menu === "bakery" ? "Bakery" : "Kitchen"}
        </Link>
        {c.parent ? (
          <>
            {" / "}
            <Link href={`/c/${c.parent.slug}`} className="hover:underline">
              {c.parent.name}
            </Link>
          </>
        ) : null}
      </nav>
      {c.bannerUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.bannerUrl} alt="" className="aspect-[21/6] w-full rounded-2xl object-cover" />
      ) : null}
      <header>
        <h1 className="font-display text-3xl font-bold text-choco-700">{c.name}</h1>
        {c.description ? <p className="mt-1 max-w-2xl text-stone-600">{c.description}</p> : null}
      </header>
      {c.children.length ? (
        <nav aria-label="Sub-categories" className="-mx-4 flex gap-2 overflow-x-auto px-4">
          {c.children.map((ch) => (
            <Link key={ch.id} href={`/c/${ch.slug}`} className="chip shrink-0 border-stone-300 hover:border-brand-400">
              {ch.name}
            </Link>
          ))}
        </nav>
      ) : null}
      <ProductListing query={queryFrom(sp, { category: slug })} basePath={`/c/${slug}`} searchParams={sp} />
    </div>
  );
}
