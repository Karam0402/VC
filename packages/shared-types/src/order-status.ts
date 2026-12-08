/**
 * Online order lifecycle. Mirrors the `OrderStatus` enum in the Prisma schema.
 * The API enforces these transitions; apps use them to render the progress bar
 * and decide which action buttons to show.
 */
export const ORDER_STATUSES = [
  "PENDING_PAYMENT",
  "PLACED",
  "CONFIRMED",
  "ACCEPTED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type FulfillmentType = "DELIVERY" | "PICKUP";
export type OrderActor = "CUSTOMER" | "STAFF" | "SYSTEM";

export const TERMINAL_ORDER_STATUSES: readonly OrderStatus[] = ["DELIVERED", "CANCELLED"];

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ["PLACED", "CANCELLED"],
  PLACED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY_FOR_PICKUP", "CANCELLED"],
  READY_FOR_PICKUP: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

/** Customers may cancel only before the kitchen accepts the order. */
const CUSTOMER_CANCELLABLE: readonly OrderStatus[] = ["PENDING_PAYMENT", "PLACED", "CONFIRMED"];

export interface TransitionContext {
  fulfillmentType: FulfillmentType;
  actor: OrderActor;
}

export type TransitionResult = { ok: true } | { ok: false; reason: string };

export function canTransitionOrder(
  from: OrderStatus,
  to: OrderStatus,
  ctx: TransitionContext,
): TransitionResult {
  if (from === to) return { ok: false, reason: `Order is already ${from}` };
  if (!TRANSITIONS[from].includes(to)) {
    return { ok: false, reason: `Cannot move order from ${from} to ${to}` };
  }
  if (to === "OUT_FOR_DELIVERY" && ctx.fulfillmentType !== "DELIVERY") {
    return { ok: false, reason: "Pickup orders are never out for delivery" };
  }
  if (from === "READY_FOR_PICKUP" && to === "DELIVERED" && ctx.fulfillmentType === "DELIVERY") {
    return { ok: false, reason: "Delivery orders must go out for delivery first" };
  }
  if (ctx.actor === "CUSTOMER") {
    if (to !== "CANCELLED") return { ok: false, reason: "Customers can only cancel orders" };
    if (!CUSTOMER_CANCELLABLE.includes(from)) {
      return { ok: false, reason: "Order is already being prepared; please contact the store" };
    }
  }
  if (from === "PENDING_PAYMENT" && to === "PLACED" && ctx.actor !== "SYSTEM") {
    return { ok: false, reason: "Only verified payment (or COD confirmation) can place an order" };
  }
  return { ok: true };
}

export function nextOrderStatuses(from: OrderStatus, ctx: TransitionContext): OrderStatus[] {
  return ORDER_STATUSES.filter((to) => canTransitionOrder(from, to, ctx).ok);
}

/** Steps shown on the customer tracking screen, per fulfilment type. */
export function trackingSteps(fulfillmentType: FulfillmentType): OrderStatus[] {
  return fulfillmentType === "DELIVERY"
    ? ["PLACED", "CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED"]
    : ["PLACED", "CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "DELIVERED"];
}
