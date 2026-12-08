"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { allowed, NAV } from "@/lib/nav";
import { useAuth } from "./auth";
import { Icon, NAV_ICON } from "./icons";
import { NotificationBell } from "./people/bell";
import { PosShell } from "./pos/pos-shell";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

export function Shell({ children }: { children: ReactNode }) {
  const { status, user, perms, signOut } = useAuth();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  if (path === "/login") return <>{children}</>;
  if (status !== "signedIn") return <div className="grid min-h-dvh place-items-center text-sm text-stone-500" aria-busy="true">Loading…</div>;

  if (path === "/pos" || path.startsWith("/pos/"))
    return <PosShell>{children}</PosShell>;
  // Kitchen screens run full-screen on a wall or counter display.
  if (path === "/kitchen") return <>{children}</>;

  const items = NAV.filter((n) => allowed(n, perms));
  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  const current = NAV.find((n) => active(n.href));
  const groups = [...new Set(items.map((i) => i.group))];

  const initials = (user?.fullName ?? user?.email ?? "U")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  const nav = (
    <nav aria-label="Main" className="space-y-6 px-3 py-4">
      {groups.map((g) => (
        <div key={g || "main"}>
          {g ? <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-[0.08em] text-white/55 uppercase">{g}</p> : null}
          <div className="space-y-0.5">
            {items
              .filter((i) => i.group === g)
              .map((i) => {
                const on = active(i.href);
                return (
                  <Link
                    key={i.href}
                    href={i.href}
                    onClick={() => setOpen(false)}
                    aria-current={on ? "page" : undefined}
                    className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition ${on ? "bg-white/10 text-white" : "text-white/75 hover:bg-white/5 hover:text-white"}`}
                  >
                    {on ? <span aria-hidden className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-brand-400" /> : null}
                    <Icon name={NAV_ICON[i.href] ?? "categories"} className={`size-[18px] ${on ? "text-brand-300" : "text-white/55 group-hover:text-white/80"}`} />
                    {i.label}
                  </Link>
                );
              })}
          </div>
        </div>
      ))}
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-3 px-5 py-5">
      <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-sm font-bold text-white shadow-[0_4px_12px_-2px_rgb(242_111_29/0.5)]">{STORE_NAME.slice(0, 1)}</span>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold text-white">{STORE_NAME}</p>
        <p className="text-xs text-white/55">Back office</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr]">
      <aside className="hidden bg-ink-900 lg:block">
        <div className="sticky top-0 flex max-h-dvh flex-col overflow-y-auto [scrollbar-color:rgb(255_255_255/0.15)_transparent] [scrollbar-width:thin]">
          {brand}
          <div className="mx-5 border-t border-white/10" />
          {nav}
        </div>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-stone-200/80 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button type="button" className="btn-ghost px-2 lg:hidden" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name="menu" className="size-5" />
          </button>
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
            <span className="hidden text-stone-500 sm:inline">{current?.group || "Home"}</span>
            <Icon name="chevron" className="hidden size-4 text-stone-400 sm:block" />
            <span className="truncate font-semibold text-stone-900">{current?.label ?? "Back office"}</span>
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm sm:gap-3">
            <NotificationBell />
            <span className="h-6 w-px bg-stone-200" aria-hidden />
            <div className="flex items-center gap-2.5">
              <span aria-hidden className="grid size-9 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700 ring-2 ring-white">{initials}</span>
              <span className="hidden leading-tight sm:block" data-testid="staff-name">
                <span className="block font-semibold text-stone-900">{user?.fullName ?? user?.email}</span>
                <span className="block text-xs text-stone-500">{user?.roles.map((r) => r.charAt(0) + r.slice(1).toLowerCase().replace(/_/g, " ")).join(", ")}</span>
              </span>
            </div>
            <button type="button" className="btn-ghost px-2.5 text-stone-600" onClick={signOut}>
              <Icon name="logout" className="size-4" />
              <span className="hidden md:inline">Sign out</span>
              <span className="sr-only md:hidden">Sign out</span>
            </button>
          </div>
        </header>
        {open ? <div className="border-b border-ink-800 bg-ink-900 lg:hidden">{nav}</div> : null}
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8">{current && !allowed(current, perms) ? <NoAccess /> : children}</main>
      </div>
    </div>
  );
}

export function NoAccess() {
  return (
    <div className="card p-8 text-center">
      <h1 className="text-lg font-semibold">You don&apos;t have access to this page</h1>
      <p className="mt-1 text-sm text-stone-600">Ask the owner to add the permission to your role.</p>
    </div>
  );
}
