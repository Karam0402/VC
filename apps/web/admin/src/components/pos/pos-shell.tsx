"use client";
import { PERMISSIONS } from "@erp/shared-types";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "../auth";
import { NoAccess } from "../shell";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

/** Full-screen layout for the counter: no sidebar, big touch targets, the till always one tap away. */
export function PosShell({ children }: { children: ReactNode }) {
  const { user, can, signOut } = useAuth();
  const path = usePathname();
  const tabs = [
    { href: "/pos", label: "Till" },
    { href: "/pos/bills", label: "Bills" },
    ...(can(PERMISSIONS.REPORTS_VIEW)
      ? [{ href: "/pos/day", label: "Day close" }]
      : []),
  ];
  return (
    <div className="flex h-dvh flex-col bg-stone-100">
      <header className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-3 py-2 print:hidden">
        <span className="mr-2 font-bold text-choco-700">{STORE_NAME}</span>
        <nav aria-label="Point of sale" className="flex gap-1">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={path === t.href ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${path === t.href ? "bg-brand-500 text-white" : "text-stone-700 hover:bg-stone-100"}`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <span
            className="hidden text-stone-600 sm:inline"
            data-testid="staff-name"
          >
            {user?.fullName ?? user?.email}
          </span>
          {can(PERMISSIONS.DASHBOARD_VIEW, PERMISSIONS.ORDERS_VIEW) ? (
            <Link href="/" className="btn-ghost">
              Back office
            </Link>
          ) : null}
          <button type="button" className="btn-outline" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>
      <main className="min-h-0 flex-1">
        {can(PERMISSIONS.POS_ACCESS) ? (
          children
        ) : (
          <div className="p-6">
            <NoAccess />
          </div>
        )}
      </main>
    </div>
  );
}
