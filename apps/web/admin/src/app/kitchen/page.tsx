"use client";
import type { KitchenStation, KitchenTicket } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { kds } from "@/lib/ops";

const STATIONS: Array<{ value: "" | KitchenStation; label: string }> = [
  { value: "", label: "All stations" },
  { value: "FOOD_KITCHEN", label: "Kitchen" },
  { value: "BAKERY", label: "Bakery" },
  { value: "BEVERAGE", label: "Drinks" },
];
const COLUMNS: Array<{ status: KitchenTicket["status"]; title: string; action: "start" | "ready" | "served"; label: string }> = [
  { status: "QUEUED", title: "New", action: "start", label: "Start" },
  { status: "IN_PROGRESS", title: "Cooking", action: "ready", label: "Ready" },
  { status: "READY", title: "Ready to hand over", action: "served", label: "Handed over" },
];
const STATION_KEY = "kds-station";

type Live = "connecting" | "live" | "offline";

/** Live kitchen tickets for a station. Updates are pushed; a slow poll covers a dropped connection. */
export default function KitchenPage() {
  const { can } = useAuth();
  const allowed = can(PERMISSIONS.KITCHEN_VIEW);
  const qc = useQueryClient();
  const [station, setStation] = useState<"" | KitchenStation>("");
  const [view, setView] = useState<"active" | "done">("active");
  const [live, setLive] = useState<Live>("connecting");
  const [sound, setSound] = useState(false);
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem(STATION_KEY);
    if (saved !== null) setStation(saved as typeof station);
  }, []);
  useEffect(() => localStorage.setItem(STATION_KEY, station), [station]);

  const key = ["kds", station, view];
  const tickets = useQuery({
    queryKey: key,
    queryFn: () => kds.tickets({ station: station || undefined, view }),
    enabled: allowed,
    refetchInterval: live === "live" ? 60_000 : 10_000,
  });

  useEffect(() => {
    if (!allowed) return;
    const socket = io("/kds", {
      path: "/api/v1/realtime",
      addTrailingSlash: false,
      auth: (cb) => void api.http.realtimeToken().then((token) => cb({ token })),
    });
    socket.on("ready", () => setLive("live"));
    socket.on("denied", () => setLive("offline"));
    socket.on("disconnect", () => setLive("offline"));
    socket.on("connect_error", () => setLive("offline"));
    socket.on("tickets.changed", () => void qc.invalidateQueries({ queryKey: ["kds"] }));
    return () => {
      socket.close();
    };
  }, [allowed, qc]);

  // A short beep when a new ticket arrives (once sound is switched on: browsers need a tap first).
  useEffect(() => {
    const ids = new Set((tickets.data?.data ?? []).filter((t) => t.status === "QUEUED").map((t) => t.id));
    if (seen.current && sound && [...ids].some((id) => !seen.current!.has(id))) beep();
    if (tickets.data) seen.current = ids;
  }, [tickets.data, sound]);

  const bump = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "start" | "ready" | "served" | "recall" }) => kds.bump(id, action),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["kds"] }),
  });
  const toggle = useMutation({
    mutationFn: (itemId: string) => kds.toggleItem(itemId),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["kds"] }),
  });

  if (!allowed) return <NoAccess />;
  const rows = tickets.data?.data ?? [];
  const canBump = can(PERMISSIONS.KITCHEN_UPDATE);
  return (
    <div className="flex min-h-dvh flex-col bg-stone-900 text-stone-100">
      <header className="flex flex-wrap items-center gap-2 border-b border-stone-700 px-4 py-2">
        <Link href="/" className="rounded px-2 py-1 text-sm text-stone-300 hover:bg-stone-800">
          ← Back office
        </Link>
        <h1 className="mr-2 text-lg font-bold">Kitchen display</h1>
        <div role="tablist" aria-label="Station" className="flex gap-1">
          {STATIONS.map((s) => (
            <button key={s.value} type="button" role="tab" aria-selected={station === s.value} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${station === s.value ? "bg-white text-stone-900" : "text-stone-300 hover:bg-stone-800"}`} onClick={() => setStation(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <button type="button" className="rounded px-2 py-1 text-stone-300 hover:bg-stone-800" onClick={() => setView(view === "active" ? "done" : "active")}>
            {view === "active" ? "Recently handed over" : "Back to live tickets"}
          </button>
          <button type="button" aria-pressed={sound} className="rounded px-2 py-1 text-stone-300 hover:bg-stone-800" onClick={() => (setSound(!sound), !sound && beep())}>
            {sound ? "🔔 Sound on" : "🔕 Sound off"}
          </button>
          <span className="inline-flex items-center gap-1.5" data-testid="kds-live" role="status">
            <span aria-hidden className={`size-2.5 rounded-full ${live === "live" ? "bg-green-400" : live === "connecting" ? "bg-amber-400" : "bg-red-400"}`} />
            {live === "live" ? "Live" : live === "connecting" ? "Connecting" : "Reconnecting (checking every 10 s)"}
          </span>
        </div>
      </header>
      {tickets.error || bump.error ? (
        <div className="p-3">
          <ErrorText error={tickets.error ?? bump.error} />
        </div>
      ) : null}
      {view === "done" ? (
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {rows.map((t) => (
            <TicketCard key={t.id} t={t} canBump={canBump} onRecall={t.status === "SERVED" ? () => bump.mutate({ id: t.id, action: "recall" }) : undefined} />
          ))}
          {rows.length === 0 ? <p className="text-stone-500">Nothing handed over in the last two hours.</p> : null}
        </div>
      ) : (
        <div className="grid flex-1 gap-3 p-4 lg:grid-cols-3">
          {COLUMNS.map((c) => {
            const list = rows.filter((t) => t.status === c.status);
            return (
              <section key={c.status} aria-label={c.title} className="flex min-h-40 flex-col rounded-xl bg-stone-800/60 p-3">
                <h2 className="mb-2 flex items-center justify-between text-sm font-semibold tracking-wide text-stone-300 uppercase">
                  {c.title} <span className="rounded-full bg-stone-700 px-2 text-xs">{list.length}</span>
                </h2>
                <div className="space-y-3">
                  {list.map((t) => (
                    <TicketCard key={t.id} t={t} canBump={canBump} action={c} busy={bump.isPending} onBump={() => bump.mutate({ id: t.id, action: c.action })} onRecall={c.status === "READY" ? () => bump.mutate({ id: t.id, action: "recall" }) : undefined} onToggle={(id) => toggle.mutate(id)} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {view === "active" && tickets.data?.meta.scheduledLater ? <p className="px-4 pb-3 text-sm text-stone-500">{tickets.data.meta.scheduledLater} more scheduled for later. They appear two hours before they are due.</p> : null}
    </div>
  );
}

function TicketCard({ t, canBump, action, busy, onBump, onRecall, onToggle }: { t: KitchenTicket; canBump: boolean; action?: (typeof COLUMNS)[number]; busy?: boolean; onBump?: () => void; onRecall?: () => void; onToggle?: (itemId: string) => void }) {
  const tone = t.late ? "border-red-500" : t.waitingMinutes >= 15 && t.status !== "READY" ? "border-amber-400" : "border-stone-600";
  return (
    <article className={`rounded-lg border-2 bg-stone-50 p-3 text-stone-900 ${tone}`} data-testid="kds-ticket" aria-label={`Ticket ${t.ticketNumber}`}>
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-bold">{t.ticketNumber}</span>
        <span className="text-xs font-semibold uppercase">{t.source.type === "ONLINE" ? (t.source.fulfillmentType === "DELIVERY" ? "Delivery" : "Pickup") : "Counter"}</span>
        {t.priority === "HIGH" || t.priority === "URGENT" ? <span className="rounded bg-red-600 px-1.5 text-xs font-semibold text-white">Rush</span> : null}
        <span className={`ml-auto text-sm font-semibold tabular-nums ${t.late ? "text-red-700" : ""}`}>{t.late ? `Late ${t.waitingMinutes} min` : `${t.waitingMinutes} min`}</span>
      </div>
      <p className="text-xs text-stone-600">
        {[t.source.customer, t.dueAt ? `due ${new Date(t.dueAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}` : null].filter(Boolean).join(" · ")}
      </p>
      <ul className="my-2 space-y-1">
        {t.items.map((i) => (
          <li key={i.id}>
            <button type="button" disabled={!onToggle || !canBump} className={`w-full rounded px-1 text-left ${i.done ? "text-stone-500 line-through" : ""}`} aria-pressed={i.done} onClick={() => onToggle?.(i.id)}>
              <span className="font-semibold">{i.quantity} ×</span> {i.name}
              {i.notes ? <span className="block text-sm text-amber-800">{i.notes}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      {t.source.notes ? <p className="mb-2 rounded bg-amber-100 p-1.5 text-sm">Note: {t.source.notes}</p> : null}
      {canBump ? (
        <div className="flex gap-2">
          {action && onBump ? (
            <button type="button" className="btn-primary flex-1 py-3 text-base" disabled={busy} onClick={onBump}>
              {action.label}
            </button>
          ) : null}
          {onRecall ? (
            <button type="button" className="btn-outline" disabled={busy} onClick={onRecall}>
              Recall
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.2);
    o.onended = () => void ctx.close();
  } catch {
    // No audio available (or blocked): the screen still updates.
  }
}
