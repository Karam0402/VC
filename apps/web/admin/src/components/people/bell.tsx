"use client";
import { formatDateTime, type AppNotification } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

/** Only same-site paths from a notification's data are followed. */
const linkOf = (n: AppNotification) => {
  const l = n.data?.link;
  return typeof l === "string" && l.startsWith("/") && !l.startsWith("//") ? l : null;
};

/** The staff inbox: alerts, assigned tasks. Polls every minute. */
export function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const q = useQuery({ queryKey: ["inbox"], queryFn: () => api.notifications.list(1), refetchInterval: 60_000 });
  const readOne = useMutation({ mutationFn: (id: string) => api.notifications.read(id), onSuccess: () => qc.invalidateQueries({ queryKey: ["inbox"] }) });
  const readAll = useMutation({ mutationFn: () => api.notifications.markRead(), onSuccess: () => qc.invalidateQueries({ queryKey: ["inbox"] }) });
  const unread = q.data?.meta.unread ?? 0;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="relative" ref={box}>
      <button type="button" className="btn-ghost relative px-2" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} onClick={() => setOpen(!open)} data-testid="bell">
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" strokeLinejoin="round" />
          <path d="M10.3 20a1.94 1.94 0 0 0 3.4 0" strokeLinecap="round" />
        </svg>
        {unread ? <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-red-600 px-1 text-[10px] leading-4 font-semibold text-white tabular-nums">{unread > 99 ? "99+" : unread}</span> : null}
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-xl border border-stone-200 bg-white shadow-lg" role="dialog" aria-label="Notifications">
          <div className="flex items-center justify-between border-b border-stone-100 px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            {unread ? (
              <button type="button" className="text-xs text-brand-700 underline" onClick={() => readAll.mutate()}>
                Mark all read
              </button>
            ) : null}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {(q.data?.data ?? []).map((n) => {
              const href = linkOf(n);
              const body = (
                <>
                  <span className={`block text-sm ${n.readAt ? "text-stone-600" : "font-semibold text-stone-900"}`}>{n.title}</span>
                  <span className="block text-xs text-stone-600">{n.body}</span>
                  <span className="block text-[11px] text-stone-500">{formatDateTime(n.createdAt)}</span>
                </>
              );
              const onClick = () => {
                if (!n.readAt) readOne.mutate(n.id);
                if (href) setOpen(false);
              };
              return (
                <li key={n.id} className={`border-b border-stone-100 last:border-0 ${n.readAt ? "" : "bg-brand-50/50"}`} data-testid="inbox-item">
                  {href ? (
                    <Link href={href} className="block px-3 py-2 hover:bg-stone-50" onClick={onClick}>
                      {body}
                    </Link>
                  ) : (
                    <button type="button" className="block w-full px-3 py-2 text-left hover:bg-stone-50" onClick={onClick}>
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {q.data?.data.length === 0 ? <p className="px-3 py-6 text-center text-sm text-stone-500">You&apos;re all caught up.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
