import { describe, expect, it } from "vitest";
import { canTransitionOrder, nextOrderStatuses, trackingSteps } from "../src/order-status";

const staffDelivery = { fulfillmentType: "DELIVERY", actor: "STAFF" } as const;
const staffPickup = { fulfillmentType: "PICKUP", actor: "STAFF" } as const;

describe("order status machine", () => {
  it("allows the happy path for delivery orders", () => {
    const path = ["PLACED", "CONFIRMED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
    for (let i = 0; i < path.length - 1; i++) {
      expect(canTransitionOrder(path[i]!, path[i + 1]!, staffDelivery)).toEqual({ ok: true });
    }
  });

  it("lets pickup orders go from ready straight to delivered", () => {
    expect(canTransitionOrder("READY_FOR_PICKUP", "DELIVERED", staffPickup).ok).toBe(true);
    expect(canTransitionOrder("READY_FOR_PICKUP", "OUT_FOR_DELIVERY", staffPickup).ok).toBe(false);
  });

  it("forces delivery orders through out-for-delivery", () => {
    expect(canTransitionOrder("READY_FOR_PICKUP", "DELIVERED", staffDelivery).ok).toBe(false);
  });

  it("never leaves a terminal status", () => {
    expect(nextOrderStatuses("DELIVERED", staffDelivery)).toEqual([]);
    expect(nextOrderStatuses("CANCELLED", staffDelivery)).toEqual([]);
  });

  it("rejects skipping steps", () => {
    expect(canTransitionOrder("PLACED", "PREPARING", staffDelivery).ok).toBe(false);
  });

  it("limits customers to early cancellation", () => {
    const customer = { fulfillmentType: "DELIVERY", actor: "CUSTOMER" } as const;
    expect(canTransitionOrder("PLACED", "CANCELLED", customer).ok).toBe(true);
    expect(canTransitionOrder("PREPARING", "CANCELLED", customer).ok).toBe(false);
    expect(canTransitionOrder("PLACED", "CONFIRMED", customer).ok).toBe(false);
  });

  it("only the system can mark a pending-payment order as placed", () => {
    expect(canTransitionOrder("PENDING_PAYMENT", "PLACED", staffDelivery).ok).toBe(false);
    expect(canTransitionOrder("PENDING_PAYMENT", "PLACED", { fulfillmentType: "DELIVERY", actor: "SYSTEM" }).ok).toBe(true);
  });

  it("builds tracking steps per fulfilment type", () => {
    expect(trackingSteps("PICKUP")).not.toContain("OUT_FOR_DELIVERY");
    expect(trackingSteps("DELIVERY")).toContain("OUT_FOR_DELIVERY");
  });
});
