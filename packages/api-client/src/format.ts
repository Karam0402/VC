import type { Availability, DietType } from "./types";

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
