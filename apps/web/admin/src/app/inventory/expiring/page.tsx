"use client";
import { formatDateTime, formatINR } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, PageHeader, Pill, Skeleton } from "@/components/ui";
import { inventory, qty } from "@/lib/ops";

const WINDOWS = [
  { hours: 24, label: "Next 24 hours" },
  { hours: 48, label: "Next 2 days" },
  { hours: 168, label: "Next 7 days" },
  { hours: 720, label: "Next 30 days" },
];

export default function ExpiringPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [hours, setHours] = useState(48);
  const key = ["stock-expiring", hours];
  const list = useQuery({ queryKey: key, queryFn: () => inventory.expiring(hours), enabled: can(PERMISSIONS.INVENTORY_VIEW) });
  const writeOff = useMutation({
    mutationFn: (id: string) => inventory.writeOff(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["stock-expiring"] });
      void qc.invalidateQueries({ queryKey: ["stock"] });
    },
  });
  if (!can(PERMISSIONS.INVENTORY_VIEW)) return <NoAccess />;
  const rows = list.data ?? [];
  const expiredValue = rows.filter((r) => r.expired).reduce((s, r) => s + Number(r.value), 0);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/inventory" className="text-brand-700 hover:underline">
          ← Stock
        </Link>
      </p>
      <PageHeader title="Expiring stock" sub="Use these first. Expired batches can't be sold or used in production until written off.">
        <select className="input w-auto" aria-label="Window" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
          {WINDOWS.map((w) => (
            <option key={w.hours} value={w.hours}>
              {w.label}
            </option>
          ))}
        </select>
      </PageHeader>
      {expiredValue > 0 ? <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{formatINR(expiredValue)} of stock has expired and is waiting to be written off.</p> : null}
      <ErrorText error={list.error ?? writeOff.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="th">Item</th>
                <th className="th">Batch</th>
                <th className="th">Use by</th>
                <th className="th text-right">Left</th>
                <th className="th text-right">Value</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-t border-stone-100" data-testid="expiring-row">
                  <td className="td">
                    <Link href={`/inventory/${b.item.id}`} className="font-medium text-brand-700 hover:underline">
                      {b.item.name}
                    </Link>
                  </td>
                  <td className="td font-mono text-xs">{b.batchNumber}</td>
                  <td className="td text-xs">
                    {formatDateTime(b.expiresAt)} {b.expired ? <Pill tone="red">Expired</Pill> : null}
                  </td>
                  <td className="td text-right tabular-nums">{qty(b.remaining, b.item.unitLabel)}</td>
                  <td className="td text-right tabular-nums">{formatINR(b.value)}</td>
                  <td className="td text-right">
                    {b.expired && can(PERMISSIONS.INVENTORY_WASTAGE) ? (
                      <button type="button" className="btn-danger" disabled={writeOff.isPending} onClick={() => writeOff.mutate(b.id)}>
                        Write off
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 ? <Empty>Nothing expires in this window.</Empty> : null}
        </div>
      )}
    </>
  );
}
