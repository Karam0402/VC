"use client";
import { PERMISSIONS } from "@erp/shared-types";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth";

const TABS = [
  { href: "/staff", label: "Team", perm: PERMISSIONS.STAFF_VIEW },
  { href: "/staff/roster", label: "Roster", perm: PERMISSIONS.STAFF_VIEW },
  { href: "/staff/attendance", label: "Attendance", perm: PERMISSIONS.STAFF_VIEW },
  { href: "/staff/tasks", label: "Tasks", perm: PERMISSIONS.TASKS_MANAGE },
];

export function StaffTabs() {
  const path = usePathname();
  const { can } = useAuth();
  return (
    <nav aria-label="Staff" className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200">
      {TABS.filter((t) => can(t.perm)).map((t) => (
        <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined} className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${path === t.href ? "border-brand-500 text-brand-700" : "border-transparent text-stone-600 hover:text-stone-900"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
