import type { MetadataRoute } from "next";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const flatten = (nodes: Awaited<ReturnType<typeof serverApi.catalog.categories>>): string[] => nodes.flatMap((n) => [n.slug, ...flatten(n.children)]);
  try {
    const [cats, first] = await Promise.all([serverApi.catalog.categories(), serverApi.catalog.products({ pageSize: 100 })]);
    const products = [...first.data];
    for (let page = 2; page <= Math.min(first.meta.totalPages, 50); page++) products.push(...(await serverApi.catalog.products({ pageSize: 100, page })).data);
    return [
      { url: base, changeFrequency: "daily", priority: 1 },
      { url: `${base}/menu/bakery` },
      { url: `${base}/menu/food` },
      { url: `${base}/cakes/custom` },
      ...flatten(cats).map((s) => ({ url: `${base}/c/${s}` })),
      ...products.map((p) => ({ url: `${base}/p/${p.slug}` })),
    ];
  } catch {
    return [{ url: base }];
  }
}
