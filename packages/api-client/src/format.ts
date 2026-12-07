import type { Availability, DietType, FulfillmentType, OrderStatus, PaymentStatus } from "./types";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 2 });

/** "1499.00" → "₹1,499"; "49.50" → "₹49.50". */
export function formatINR(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined || amount === "") return "";
  const n = typeof amount === "number" ? amount : Number(amount);
  const s = inr.format(n);
  return s.endsWith(".00") ? s.slice(0, -3) : s;
}

export function formatPaise(paise: number): string {
  return formatINR(paise / 100);
}

export const DIET_LABEL: Record<DietType, string> = { VEG: "Veg", NON_VEG: "Non-veg", EGG: "Contains egg", VEGAN: "Vegan" };

const istTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", weekday: "short" });

export function availabilityMessage(a: Availability): string | null {
  if (a.available) return null;
  switch (a.reason) {
    case "SOLD_OUT":
      return a.availableAgainAt ? `Sold out, back ${istTime.format(new Date(a.availableAgainAt))}` : "Sold out";
    case "NOT_TODAY":
      return "Not available today";
    case "OUTSIDE_HOURS":
      return a.availableAgainAt ? `Available from ${istTime.format(new Date(a.availableAgainAt))}` : "Not available right now";
    default:
      return "Currently unavailable";
  }
}

/** "+919876543210" → "+91 98765 43210". */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const m = /^\+91(\d{5})(\d{5})$/.exec(phone);
  return m ? `+91 ${m[1]} ${m[2]}` : phone;
}

/** Customer-facing words for each order status (pickup orders say "Ready for pickup" / "Picked up"). */
export function orderStatusLabel(status: OrderStatus, fulfillment: FulfillmentType = "DELIVERY"): string {
  switch (status) {
    case "PENDING_PAYMENT":
      return "Waiting for payment";
    case "PLACED":
      return "Order placed";
    case "CONFIRMED":
      return "Confirmed";
    case "ACCEPTED":
      return "Accepted by the kitchen";
    case "PREPARING":
      return "Being prepared";
    case "READY_FOR_PICKUP":
      return fulfillment === "PICKUP" ? "Ready for pickup" : "Packed";
    case "OUT_FOR_DELIVERY":
      return "Out for delivery";
    case "DELIVERED":
      return fulfillment === "PICKUP" ? "Picked up" : "Delivered";
    case "CANCELLED":
      return "Cancelled";
  }
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  UNPAID: "Pay on delivery",
  PENDING: "Payment pending",
  PAID: "Paid",
  PARTIALLY_REFUNDED: "Partly refunded",
  REFUNDED: "Refunded",
  FAILED: "Payment failed",
};

const istDateTime = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const istDay = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });

/** "7 Dec, 4:30 pm" in IST. */
export function formatDateTime(iso: string | Date | null | undefined): string {
  return iso ? istDateTime.format(new Date(iso)) : "";
}

/** "2026-12-08" → "Tue, 8 Dec". */
export function formatDay(date: string): string {
  return istDay.format(new Date(`${date}T12:00:00+05:30`));
}
