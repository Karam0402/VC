"use client";
import { formatDateTime, type StockTransfer } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { transferSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton } from "@/components/ui";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";
import { inventory, qty } from "@/lib/ops";
import { ItemPicker } from "@/components/ops/item-picker";

const STATUS: Record<StockTransfer["status"], { label: string; tone: "stone" | "amber" | "green" | "red" }> = {
  DRAFT: { label: "Draft", tone: "stone" },
  IN_TRANSIT: { label: "On the way", tone: "amber" },
  RECEIVED: { label: "Received", tone: "green" },
  CANCELLED: { label: "Cancelled", tone: "red" },
};

export default function TransfersPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<StockTransfer | null>(null);
  const list = useQuery({ queryKey: ["transfers"], queryFn: () => inventory.transfers.list(), enabled: can(PERMISSIONS.INVENTORY_VIEW) });
  const branches = useQuery({ queryKey: ["stock-branches"], queryFn: () => inventory.branches(), enabled: can(PERMISSIONS.INVENTORY_VIEW) });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "dispatch" | "cancel" }) => inventory.transfers[action](id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["transfers"] });
      void qc.invalidateQueries({ queryKey: ["stock"] });
    },
  });
  if (!can(PERMISSIONS.INVENTORY_VIEW)) return <NoAccess />;
  const here = branches.data?.find((b) => b.current)?.id;
  const canMove = can(PERMISSIONS.INVENTORY_TRANSFER);
  const others = (branches.data ?? []).filter((b) => !b.current);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/inventory" className="text-brand-700 hover:underline">
          ← Stock
        </Link>
      </p>
      <PageHeader title="Transfers between branches" sub="Stock leaves when you send it and arrives when the other branch receives it">
        {canMove && others.length ? (
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
            New transfer
          </button>
        ) : null}
      </PageHeader>
      {branches.data && others.length === 0 ? <p className="mb-3 text-sm text-stone-600">There is only one branch, so there is nowhere to transfer to yet.</p> : null}
      <ErrorText error={list.error ?? act.error} />
      {list.isPending ? (
        <Skeleton h="h-64" />
      ) : (
        <div className="space-y-3">
          {(list.data ?? []).map((t) => (
            <div key={t.id} className="card p-4" data-testid="transfer">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold">{t.transferNumber}</span>
                <Pill tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Pill>
                <span className="text-sm text-stone-600">
                  {t.from.name} → {t.to.name}
                </span>
                <span className="ml-auto text-xs text-stone-500">{formatDateTime(t.receivedAt ?? t.dispatchedAt ?? t.createdAt)}</span>
              </div>
              <ul className="mt-2 text-sm">
                {t.items.map((i) => (
                  <li key={i.inventoryItemId}>
                    {i.name}: {qty(i.quantity, i.unitLabel)}
                    {i.receivedQuantity !== null && i.receivedQuantity !== i.quantity ? <span className="text-amber-800"> (received {qty(i.receivedQuantity, i.unitLabel)})</span> : null}
                  </li>
                ))}
              </ul>
              {t.notes ? <p className="mt-1 text-xs text-stone-500">{t.notes}</p> : null}
              {canMove ? (
                <div className="mt-3 flex gap-2">
                  {t.status === "DRAFT" && t.from.id === here ? (
                    <button type="button" className="btn-primary" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: "dispatch" })}>
                      Send now
                    </button>
                  ) : null}
                  {t.status === "IN_TRANSIT" && t.to.id === here ? (
                    <button type="button" className="btn-primary" onClick={() => setReceiving(t)}>
                      Receive
                    </button>
                  ) : null}
                  {t.status === "DRAFT" || t.status === "IN_TRANSIT" ? (
                    <button type="button" className="btn-ghost" disabled={act.isPending} onClick={() => act.mutate({ id: t.id, action: "cancel" })}>
                      Cancel transfer
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
          {list.data?.length === 0 ? (
            <div className="card">
              <Empty>No transfers yet.</Empty>
            </div>
          ) : null}
        </div>
      )}
      {creating ? <NewTransfer branches={others} onClose={() => setCreating(false)} /> : null}
      {receiving ? <Receive transfer={receiving} onClose={() => setReceiving(null)} /> : null}
    </>
  );
}

function NewTransfer({ branches, onClose }: { branches: Array<{ id: string; name: string }>; onClose: () => void }) {
  const qc = useQueryClient();
  const [toBranchId, setTo] = useState(branches[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Array<{ id: string; name: string; unitLabel: string; quantity: string }>>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const m = useMutation({
    mutationFn: () => {
      const r = validate(transferSchema, { toBranchId, notes: notes || undefined, items: lines.map((l) => ({ inventoryItemId: l.id, quantity: l.quantity })) });
      if (!r.ok) throw r.errors;
      return inventory.transfers.create(r.data);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["transfers"] });
      onClose();
    },
    onError: (e) => setErrors(e instanceof Error ? apiErrors(e) : (e as FieldErrors)),
  });
  return (
    <Modal open wide title="New transfer" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setErrors({});
          m.mutate();
        }}
      >
        <FormError message={errors._ ?? errors.items} />
        <Field id="tr-to" label="Send to" error={errors.toBranchId}>
          <select id="tr-to" className="input" value={toBranchId} onChange={(e) => setTo(e.target.value)}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <ItemPicker label="Add item" exclude={lines.map((l) => l.id)} onPick={(i) => setLines([...lines, { id: i.id, name: i.name, unitLabel: i.unitLabel, quantity: "" }])} />
        {lines.map((l, n) => (
          <div key={l.id} className="flex items-end gap-2">
            <div className="flex-1 text-sm">{l.name}</div>
            <div className="w-32">
              <Field id={`tr-q-${n}`} label={`Qty (${l.unitLabel})`} inputMode="decimal" value={l.quantity} error={errors[`items.${n}.quantity`]} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, quantity: e.target.value } : x)))} />
            </div>
            <button type="button" className="btn-ghost" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>
              ✕
            </button>
          </div>
        ))}
        <Field id="tr-notes" label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending || lines.length === 0}>
            Save as draft
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Receive({ transfer, onClose }: { transfer: StockTransfer; onClose: () => void }) {
  const qc = useQueryClient();
  const [got, setGot] = useState<Record<string, string>>(Object.fromEntries(transfer.items.map((i) => [i.inventoryItemId, qty(i.quantity)])));
  const m = useMutation({
    mutationFn: () => inventory.transfers.receive(transfer.id, transfer.to.id, { items: transfer.items.map((i) => ({ inventoryItemId: i.inventoryItemId, receivedQuantity: got[i.inventoryItemId] || "0" })) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["transfers"] });
      void qc.invalidateQueries({ queryKey: ["stock"] });
      onClose();
    },
  });
  return (
    <Modal open title={`Receive ${transfer.transferNumber}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <ErrorText error={m.error} />
        <p className="text-sm text-stone-600">Enter what actually arrived. Any shortfall stays on the transfer record.</p>
        {transfer.items.map((i) => (
          <Field key={i.inventoryItemId} id={`rcv-${i.inventoryItemId}`} label={`${i.name} (sent ${qty(i.quantity, i.unitLabel)})`} inputMode="decimal" value={got[i.inventoryItemId] ?? ""} onChange={(e) => setGot({ ...got, [i.inventoryItemId]: e.target.value })} />
        ))}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={m.isPending}>
            Receive into stock
          </button>
        </div>
      </form>
    </Modal>
  );
}
