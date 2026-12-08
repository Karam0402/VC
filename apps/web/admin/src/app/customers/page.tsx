"use client";
import { formatDateTime, formatINR, formatPhone } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, PageHeader, Pager, Pill, Skeleton } from "@/components/ui";
import { admin } from "@/lib/api";
import { exportPages } from "@/lib/csv";

export default function CustomersPage() {
  const { can } = useAuth();
  const allowed = can(PERMISSIONS.CUSTOMERS_VIEW);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"recent" | "spent" | "orders">("recent");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [q, sort, status]);
  const list = useQuery({
    queryKey: ["admin-customers", { q, sort, status, page }],
    queryFn: () => admin.customers.list({ q: q || undefined, sort, status: status || undefined, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
    enabled: allowed,
  });
  const exportCsv = useMutation({
    mutationFn: () =>
      exportPages(
        (p) => admin.customers.list({ q: q || undefined, sort, status: status || undefined, page: p, pageSize: 100 }),
        ["Name", "Phone", "Email", "Status", "Orders", "Spent (INR)", "Points", "Last order", "Joined"],
        (c) => [c.fullName, c.phone, c.email, c.status, c.orders, c.spent, c.loyaltyBalance, c.lastOrderAt ? formatDateTime(c.lastOrderAt) : "", formatDateTime(c.joinedAt)],
        `customers-${new Date().toISOString().slice(0, 10)}.csv`,
      ),
  });
  if (!allowed) return <NoAccess />;
  return (
    <>
      <PageHeader title="Customers">
        <button type="button" className="btn-outline" onClick={() => exportCsv.mutate()} disabled={exportCsv.isPending}>
          {exportCsv.isPending ? "Exporting…" : "Export CSV"}
        </button>
      </PageHeader>
      <ErrorText error={exportCsv.error} />
      <div className="mb-4 flex flex-wrap gap-2">
        <input className="input max-w-xs" type="search" placeholder="Name, phone or email" aria-label="Search customers" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input w-auto" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="recent">Newest first</option>
          <option value="spent">Highest spend</option>
          <option value="orders">Most orders</option>
        </select>
        <select className="input w-auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="BLOCKED">Blocked</option>
        </select>
      </div>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Customer</th>
                <th className="th text-right">Orders</th>
                <th className="th text-right">Spent</th>
                <th className="th text-right">Points</th>
                <th className="th">Last order</th>
                <th className="th">Joined</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((c) => (
                <tr key={c.id} className="border-t border-stone-100" data-testid="customer-row">
                  <td className="td">
                    <Link href={`/customers/${c.id}`} className="font-medium text-brand-700 hover:underline">
                      {c.fullName ?? "Unnamed"}
                    </Link>{" "}
                    {c.status !== "ACTIVE" ? <Pill tone="red">{c.status === "BLOCKED" ? "Blocked" : "Suspended"}</Pill> : null}
                    <div className="text-xs text-stone-500">{[formatPhone(c.phone), c.email].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="td text-right tabular-nums">{c.orders}</td>
                  <td className="td text-right tabular-nums">{formatINR(c.spent)}</td>
                  <td className="td text-right tabular-nums">{c.loyaltyBalance}</td>
                  <td className="td text-xs">{c.lastOrderAt ? formatDateTime(c.lastOrderAt) : "—"}</td>
                  <td className="td text-xs">{formatDateTime(c.joinedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.data.length === 0 ? <Empty>No customers found.</Empty> : null}
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </div>
      )}
    </>
  );
}
