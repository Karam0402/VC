"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/purchases", label: "Purchase orders" },
  { href: "/purchases/bills", label: "Bills & payments" },
  { href: "/purchases/suppliers", label: "Suppliers" },
];

export function PurchasingTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Purchasing" className="mb-4 flex gap-1 border-b border-stone-200">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${path === t.href ? "border-brand-500 text-brand-700" : "border-transparent text-stone-600 hover:text-stone-900"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
