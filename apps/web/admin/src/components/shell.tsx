"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { allowed, NAV } from "@/lib/nav";
import { useAuth } from "./auth";
import { PosShell } from "./pos/pos-shell";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

export function Shell({ children }: { children: ReactNode }) {
  const { status, user, perms, signOut } = useAuth();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  if (path === "/login") return <>{children}</>;
  if (status !== "signedIn")
    return (
      <div
        className="grid min-h-dvh place-items-center text-sm text-stone-500"
        aria-busy="true"
      >
        Loading…
      </div>
    );

  if (path === "/pos" || path.startsWith("/pos/"))
    return <PosShell>{children}</PosShell>;

  const items = NAV.filter((n) => allowed(n, perms));
  const active = (href: string) =>
    href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
  const current = NAV.find((n) => active(n.href));
  const groups = [...new Set(items.map((i) => i.group))];

  const nav = (
    <nav aria-label="Main" className="space-y-5 p-3">
      {groups.map((g) => (
        <div key={g || "main"}>
          {g ? (
            <p className="px-3 pb-1 text-xs font-semibold tracking-wide text-stone-400 uppercase">
              {g}
            </p>
          ) : null}
          {items
            .filter((i) => i.group === g)
            .map((i) => (
              <Link
                key={i.href}
                href={i.href}
                onClick={() => setOpen(false)}
                aria-current={active(i.href) ? "page" : undefined}
                className={`block rounded-lg px-3 py-2 text-sm font-medium ${active(i.href) ? "bg-brand-50 text-brand-700" : "text-stone-700 hover:bg-stone-100"}`}
              >
                {i.label}
              </Link>
            ))}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="hidden border-r border-stone-200 bg-white lg:block">
        <div className="sticky top-0 max-h-dvh overflow-y-auto">
          <p className="px-6 pt-5 pb-1 text-lg font-bold text-choco-700">
            {STORE_NAME}
          </p>
          <p className="px-6 text-xs text-stone-500">Back office</p>
          {nav}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-stone-200 bg-white/95 px-4 py-2.5 backdrop-blur">
          <button
            type="button"
            className="btn-ghost lg:hidden"
            aria-label="Open menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            ☰
          </button>
          <span className="text-sm font-semibold text-stone-700 lg:hidden">
            {STORE_NAME}
          </span>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span
              className="hidden text-stone-600 sm:inline"
              data-testid="staff-name"
            >
              {user?.fullName ?? user?.email}{" "}
              <span className="text-stone-400">· {user?.roles.join(", ")}</span>
            </span>
            <button type="button" className="btn-outline" onClick={signOut}>
              Sign out
            </button>
          </div>
        </header>
        {open ? (
          <div className="border-b border-stone-200 bg-white lg:hidden">
            {nav}
          </div>
        ) : null}
        <main className="mx-auto max-w-7xl p-4 sm:p-6">
          {current && !allowed(current, perms) ? <NoAccess /> : children}
        </main>
      </div>
    </div>
  );
}

export function NoAccess() {
  return (
    <div className="card p-8 text-center">
      <h1 className="text-lg font-semibold">
        You don&apos;t have access to this page
      </h1>
      <p className="mt-1 text-sm text-stone-600">
        Ask the owner to add the permission to your role.
      </p>
    </div>
  );
}
