import type { ProductQuery } from "@erp/api-client";
import Link from "next/link";
import { Suspense } from "react";
import { serverApi } from "@/lib/server-api";
import { Filters } from "./filters";
import { ProductGrid } from "./product-card";

export type SearchParams = Record<string, string | string[] | undefined>;

// Diets the API accepts; a stale or hand-typed ?diet= value is dropped instead of breaking the page.
const DIETS = new Set(["VEG", "EGG", "NON_VEG"]);
const PASS = ["q", "diet", "sort", "minPrice", "maxPrice", "featured", "recommended", "customCake", "tag", "page"] as const;

export function queryFrom(sp: SearchParams, fixed: ProductQuery = {}): ProductQuery {
  const q: ProductQuery = { pageSize: 24, ...fixed };
  for (const k of PASS) {
    const v = sp[k];
    if (typeof v !== "string" || !v) continue;
    if (k === "diet" && !DIETS.has(v)) continue;
    (q as Record<string, string>)[k] = v;
  }
  if (q.q && !sp.sort) q.sort = "relevance";
  return q;
}

export async function ProductListing({ query, basePath, searchParams }: { query: ProductQuery; basePath: string; searchParams: SearchParams }) {
  const { data, meta } = await serverApi.catalog.products(query);
  const pageHref = (page: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams)) if (typeof v === "string") p.set(k, v);
    p.set("page", String(page));
    return `${basePath}?${p.toString()}`;
  };
  return (
    <div className="space-y-5">
      <Suspense>
        <Filters total={meta.total} />
      </Suspense>
      {data.length ? (
        <ProductGrid products={data} />
      ) : (
        <div className="rounded-xl bg-cream-100 p-10 text-center">
          <p className="font-medium">No items match these filters.</p>
          <Link href={basePath} className="mt-2 inline-block text-sm text-brand-600 hover:underline">
            Clear filters
          </Link>
        </div>
      )}
      {meta.totalPages > 1 ? (
        <nav className="flex items-center justify-center gap-2" aria-label="Pages">
          {meta.page > 1 ? (
            <Link className="btn-outline" href={pageHref(meta.page - 1)}>
              Previous
            </Link>
          ) : null}
          <span className="text-sm text-stone-600">
            Page {meta.page} of {meta.totalPages}
          </span>
          {meta.page < meta.totalPages ? (
            <Link className="btn-outline" href={pageHref(meta.page + 1)}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
