"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth, useRequireAuth } from "@/components/auth-context";

const NAV = [
  { href: "/account/orders", label: "Orders" },
  { href: "/account", label: "Profile" },
  { href: "/account/addresses", label: "Addresses" },
  { href: "/account/wishlist", label: "Wishlist" },
  { href: "/account/rewards", label: "Rewards & referrals" },
  { href: "/account/security", label: "Password & sign-in" },
];

export default function AccountLayout({ children }: { children: ReactNode }) {
  const ready = useRequireAuth();
  const path = usePathname();
  const { signOut } = useAuth();
  if (!ready) return <div className="h-64 animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  return (
    <div className="grid gap-6 md:grid-cols-[220px_1fr]">
      <nav aria-label="Account" className="flex gap-1 overflow-x-auto md:flex-col">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined} className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${path === n.href || (n.href === "/account/orders" && path.startsWith(n.href)) ? "bg-brand-50 text-brand-700" : "text-stone-700 hover:bg-stone-100"}`}>
            {n.label}
          </Link>
        ))}
        <button type="button" onClick={signOut} className="shrink-0 rounded-lg px-3 py-2 text-left text-sm font-medium text-stone-500 hover:bg-stone-100">
          Sign out
        </button>
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
