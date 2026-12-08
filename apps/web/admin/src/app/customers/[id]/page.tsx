"use client";
import { formatDateTime, formatINR, formatPhone } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { ErrorText, Modal, PageHeader, Pill, Skeleton, StatusBadge } from "@/components/ui";
import { admin } from "@/lib/api";

export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.CUSTOMERS_VIEW);
  const q = useQuery({ queryKey: ["admin-customer", id], queryFn: () => admin.customers.get(id), enabled: allowed });
  const [pointsOpen, setPointsOpen] = useState(false);
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [blockOpen, setBlockOpen] = useState(false);
  const [reason, setReason] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin-customer", id] });
    void qc.invalidateQueries({ queryKey: ["admin-customers"] });
  };
  const adjust = useMutation({
    mutationFn: () => admin.customers.adjustPoints(id, Number(points), note.trim()),
    onSuccess: () => {
      setPointsOpen(false);
      setPoints("");
      setNote("");
      refresh();
    },
  });
  const setStatus = useMutation({
    mutationFn: (status: "ACTIVE" | "BLOCKED") => admin.customers.setStatus(id, status, reason.trim()),
    onSuccess: () => {
      setBlockOpen(false);
      setReason("");
      refresh();
    },
  });

  if (!allowed) return <NoAccess />;
  if (q.isPending) return <Skeleton h="h-96" />;
  if (q.isError) return <ErrorText error={q.error} />;
  const c = q.data;
  const canManage = can(PERMISSIONS.CUSTOMERS_MANAGE);
  const blocked = c.status !== "ACTIVE";

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/customers" className="text-brand-700 hover:underline">
          ← Customers
        </Link>
      </p>
      <PageHeader title={c.fullName ?? "Unnamed customer"} sub={`Joined ${formatDateTime(c.joinedAt)}${c.lastLoginAt ? ` · last signed in ${formatDateTime(c.lastLoginAt)}` : ""}`}>
        {blocked ? <Pill tone="red">Blocked</Pill> : <Pill tone="green">Active</Pill>}
        {canManage ? (
          <>
            <button type="button" className="btn-outline" onClick={() => setPointsOpen(true)}>
              Adjust points
            </button>
            <button type="button" className={blocked ? "btn-outline" : "btn-outline text-red-700"} onClick={() => setBlockOpen(true)}>
              {blocked ? "Unblock" : "Block"}
            </button>
          </>
        ) : null}
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Orders", String(c.stats.orders)],
          ["Total spent", formatINR(c.stats.spent)],
          ["Average order", formatINR(c.stats.avgOrderValue)],
          ["Loyalty points", String(c.loyaltyBalance)],
        ].map(([l, v]) => (
          <div key={l} className="card p-4">
            <p className="text-xs text-stone-500">{l}</p>
            <p className="text-xl font-bold tabular-nums" data-testid={l === "Loyalty points" ? "points-balance" : undefined}>
              {v}
            </p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-4 text-sm">
          <h2 className="mb-2 font-semibold">Contact</h2>
          <p>{formatPhone(c.phone) || "No phone"}</p>
          <p>{c.email ?? "No email"}</p>
          {c.dateOfBirth ? <p className="mt-2">Birthday: {c.dateOfBirth}</p> : null}
          {c.anniversaryDate ? <p>Anniversary: {c.anniversaryDate}</p> : null}
          {c.referralCode ? <p className="mt-2">Referral code: {c.referralCode} ({c.referrals} joined)</p> : null}
          {c.referredBy ? <p>Referred by {c.referredBy.fullName ?? "a customer"}</p> : null}
          <h3 className="mt-4 mb-1 font-semibold">Addresses</h3>
          {c.addresses.length === 0 ? <p className="text-stone-500">None saved.</p> : null}
          <ul className="space-y-2">
            {c.addresses.map((a) => (
              <li key={a.id}>
                <span className="font-medium">{a.label}</span> {a.isDefault ? <Pill>Default</Pill> : null}
                <span className="block text-stone-600">{a.line}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card lg:col-span-2">
          <h2 className="border-b border-stone-100 p-4 font-semibold">Recent orders</h2>
          {c.orders.length === 0 ? <p className="p-4 text-sm text-stone-500">No orders yet.</p> : null}
          <ul>
            {c.orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5 text-sm last:border-0">
                <span>
                  {can(PERMISSIONS.ORDERS_VIEW) ? (
                    <Link href={`/orders/${o.id}`} className="font-medium text-brand-700 hover:underline">
                      {o.orderNumber}
                    </Link>
                  ) : (
                    o.orderNumber
                  )}{" "}
                  <span className="text-xs text-stone-500">{formatDateTime(o.createdAt)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <StatusBadge status={o.status} fulfillment={o.fulfillmentType} />
                  <span className="tabular-nums">{formatINR(o.total)}</span>
                </span>
              </li>
            ))}
          </ul>
          <h2 className="border-y border-stone-100 p-4 font-semibold">Points history</h2>
          {c.loyalty.length === 0 ? <p className="p-4 text-sm text-stone-500">No points activity.</p> : null}
          <ul>
            {c.loyalty.map((l) => (
              <li key={l.id} className="flex justify-between gap-2 border-b border-stone-100 px-4 py-2 text-sm last:border-0">
                <span>
                  {l.note ?? l.type.toLowerCase()} <span className="text-xs text-stone-500">· {formatDateTime(l.createdAt)}</span>
                </span>
                <span className="tabular-nums">
                  {l.points > 0 ? `+${l.points}` : l.points} <span className="text-xs text-stone-500">→ {l.balanceAfter}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <Modal open={pointsOpen} title="Adjust loyalty points" onClose={() => setPointsOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            adjust.mutate();
          }}
        >
          <p className="text-sm text-stone-600">Current balance: {c.loyaltyBalance} points. Use a minus sign to take points away.</p>
          <Field id="pts" label="Points" type="number" required step={1} value={points} onChange={(e) => setPoints(e.target.value)} />
          <Field id="pts-note" label="Reason (the customer sees this)" required minLength={3} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          <ErrorText error={adjust.error} />
          <button type="submit" className="btn-primary" disabled={adjust.isPending || !Number(points) || note.trim().length < 3}>
            {adjust.isPending ? "Saving…" : "Save"}
          </button>
        </form>
      </Modal>

      <Modal open={blockOpen} title={blocked ? "Unblock customer" : "Block customer"} onClose={() => setBlockOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setStatus.mutate(blocked ? "ACTIVE" : "BLOCKED");
          }}
        >
          <p className="text-sm text-stone-600">{blocked ? "They can sign in and order again." : "They are signed out everywhere and can't sign in or order until unblocked."}</p>
          <Field id="blk-reason" label="Reason (staff only)" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          <ErrorText error={setStatus.error} />
          <button type="submit" className={blocked ? "btn-primary" : "btn-danger"} disabled={setStatus.isPending || reason.trim().length < 3}>
            {blocked ? "Unblock" : "Block customer"}
          </button>
        </form>
      </Modal>
    </>
  );
}
