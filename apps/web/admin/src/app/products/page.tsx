"use client";
import { DIET_LABEL, formatINR } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, PageHeader, Pager, Pill, Skeleton, Toggle } from "@/components/ui";
import { admin } from "@/lib/api";
import { flattenCategories } from "@/lib/categories";

export default function ProductsPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [categoryId, setCategoryId] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [q, status, categoryId]);

  const allowed = can(PERMISSIONS.PRODUCTS_VIEW);
  const categories = useQuery({ queryKey: ["admin-categories"], queryFn: admin.categories.tree, enabled: allowed });
  const list = useQuery({
    queryKey: ["admin-products", { q, status, categoryId, page }],
    queryFn: () => admin.products.list({ q: q || undefined, status, categoryId: categoryId || undefined, page, pageSize: 25, sort: q ? "relevance" : "name" }),
    placeholderData: keepPreviousData,
    enabled: allowed,
  });
  const toggle = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => admin.products.toggle(id, on),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin-products"] }),
  });

  if (!allowed) return <NoAccess />;
  const canEdit = can(PERMISSIONS.PRODUCTS_UPDATE);

  return (
    <>
      <PageHeader title="Products" sub="Turn an item off to hide it from the website, app and counter.">
        {can(PERMISSIONS.PRODUCTS_CREATE) ? (
          <Link href="/products/new" className="btn-primary">
            New product
          </Link>
        ) : null}
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" type="search" placeholder="Search by name" aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-auto" aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">All categories</option>
          {flattenCategories(categories.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select className="input w-auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="all">On and off</option>
          <option value="active">On only</option>
          <option value="inactive">Off only</option>
        </select>
      </div>
      <ErrorText error={list.error ?? toggle.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Product</th>
                <th className="th">Category</th>
                <th className="th">Price</th>
                <th className="th">Sold on</th>
                <th className="th">On sale</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((p) => (
                <tr key={p.id} className="border-t border-stone-100" data-testid="product-row">
                  <td className="td">
                    <div className="flex items-center gap-3">
                      {p.imageUrl ? <img src={p.imageUrl} alt="" className="size-10 rounded object-cover" /> : <div className="size-10 rounded bg-stone-100" />}
                      <div>
                        <Link href={`/products/${p.id}`} className="font-medium text-brand-700 hover:underline">
                          {p.name}
                        </Link>
                        <div className="text-xs text-stone-500">
                          {DIET_LABEL[p.dietType]} · {p.variantCount} option{p.variantCount === 1 ? "" : "s"}
                          {p.isFeatured ? " · Featured" : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="td">{p.category.name}</td>
                  <td className="td tabular-nums">{p.priceFrom ? `${p.variantCount > 1 ? "from " : ""}${formatINR(p.priceFrom)}` : "—"}</td>
                  <td className="td">
                    <div className="flex flex-wrap gap-1">
                      {p.availableOnline ? <Pill>Online</Pill> : null}
                      {p.availableInPos ? <Pill>Counter</Pill> : null}
                    </div>
                  </td>
                  <td className="td">
                    <Toggle checked={p.isActive} disabled={!canEdit || toggle.isPending} label={p.isActive ? "On" : "Off"} onChange={(on) => toggle.mutate({ id: p.id, on })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>No products found.</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}
    </>
  );
}
