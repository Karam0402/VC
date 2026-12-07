"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth } from "./auth-context";
import { CartBadge } from "./cart";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

function SearchBox({ className = "" }: { className?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  return (
    <form
      role="search"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <label className="sr-only" htmlFor="site-search">
        Search cakes, snacks and meals
      </label>
      <input id="site-search" className="input rounded-full bg-stone-50" placeholder="Search cakes, snacks, meals…" value={q} onChange={(e) => setQ(e.target.value)} />
    </form>
  );
}

export function Header() {
  const { status, user } = useAuth();
  const path = usePathname();
  const nav = [
    { href: "/menu/bakery", label: "Bakery" },
    { href: "/menu/food", label: "Food" },
    { href: "/cakes/custom", label: "Custom cake" },
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
        <Link href="/" className="font-display text-xl font-bold text-choco-500">
          {STORE_NAME}
        </Link>
        <nav className="hidden gap-1 md:flex" aria-label="Main">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={`rounded-lg px-3 py-2 text-sm font-medium ${path.startsWith(n.href) ? "bg-brand-50 text-brand-700" : "text-stone-700 hover:bg-stone-100"}`}>
              {n.label}
            </Link>
          ))}
        </nav>
        <Suspense>
          <SearchBox className="ml-auto hidden w-72 sm:block" />
        </Suspense>
        <div className="ml-auto flex items-center gap-1 sm:ml-0">
          <CartBadge />
          {status === "signedIn" ? (
            <>
              <Link href="/account/wishlist" className="btn-ghost" aria-label="Wishlist">
                ♡<span className="hidden lg:inline">Wishlist</span>
              </Link>
              <Link href="/account" className="btn-ghost" data-testid="account-link">
                <span className="grid size-7 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{(user?.fullName ?? "U").slice(0, 1).toUpperCase()}</span>
                <span className="hidden lg:inline">{user?.fullName?.split(" ")[0] ?? "Account"}</span>
              </Link>
            </>
          ) : status === "signedOut" ? (
            <Link href="/login" className="btn-primary">
              Sign in
            </Link>
          ) : (
            <span className="h-10 w-20 animate-pulse rounded-lg bg-stone-100" />
          )}
        </div>
      </div>
      <div className="px-4 pb-3 sm:hidden">
        <Suspense>
          <SearchBox />
        </Suspense>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden" aria-label="Main mobile">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} className="chip shrink-0 border-stone-200">
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
