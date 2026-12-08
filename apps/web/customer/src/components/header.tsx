"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth } from "./auth-context";
import { CartBadge } from "./cart";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Velvet Crust";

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
      <div className="relative">
        <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-stone-400" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input id="site-search" className="input rounded-full border-stone-200 bg-stone-100/70 pl-10 shadow-none focus:bg-white" placeholder="Search cakes, snacks, meals…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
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
    <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
      <div className="bg-ink-900 px-4 py-2 text-center text-xs font-medium text-white/85">
        <span className="hidden sm:inline">Baked fresh every morning · </span>Order online for <span className="text-brand-300">delivery or pickup</span>
      </div>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4">
        <Link href="/" className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="size-11 rounded-full" />
          <span className="leading-tight">
            <span className="block text-base font-bold tracking-tight whitespace-nowrap text-stone-900 sm:text-lg">{STORE_NAME}</span>
            <span className="hidden text-[11px] font-medium tracking-[0.14em] text-stone-500 uppercase sm:block">Homemade Bakery</span>
          </span>
        </Link>
        <nav className="hidden gap-1 md:flex" aria-label="Main">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={`relative rounded-lg px-3 py-2 text-[15px] font-medium transition ${path.startsWith(n.href) ? "text-brand-700" : "text-stone-600 hover:text-stone-900"}`}>
              {n.label}
            </Link>
          ))}
        </nav>
        <Suspense>
          <SearchBox className="ml-auto hidden w-80 sm:block" />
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
            <Link href="/login" className="btn-primary ml-1 rounded-full px-5">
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
