import type { Metadata } from "next";
import { ProductListing, queryFrom, type SearchParams } from "@/components/product-listing";

type Props = { searchParams: Promise<SearchParams> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = (await searchParams).q;
  return { title: typeof q === "string" && q ? `Results for "${q}"` : "Search", robots: { index: false } };
}

export default async function SearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-bold text-choco-700">{q ? <>Results for &ldquo;{q}&rdquo;</> : "All items"}</h1>
      <ProductListing query={queryFrom(sp)} basePath="/search" searchParams={sp} />
    </div>
  );
}
