import type { OrderStatus } from "@erp/api-client";

const TONE: Partial<Record<OrderStatus, string>> = {
  PENDING_PAYMENT: "bg-amber-100 text-amber-800",
  DELIVERED: "bg-veg/10 text-veg",
  CANCELLED: "bg-stone-200 text-stone-600",
};

export function StatusBadge({ status, label }: { status: OrderStatus; label: string }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[status] ?? "bg-brand-50 text-brand-700"}`} data-testid="order-status">{label}</span>;
}
