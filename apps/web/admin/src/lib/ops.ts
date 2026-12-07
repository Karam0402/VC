"use client";
import { api } from "./api";

/** Back-of-house endpoints: stock, purchasing, production and the kitchen display. */
export const inventory = api.inventory;
export const purchases = api.purchases;
export const production = api.production;
export const kds = api.kds;

/** Today's date in India (the business day), as YYYY-MM-DD. */
export function istToday(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
}

/** "2.500" → "2.5", keeps whole numbers clean. */
export function qty(v: string | number | null | undefined, unit?: string): string {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  const s = Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)));
  return unit ? `${s} ${unit}` : s;
}

export const MOVEMENT_LABEL: Record<string, string> = {
  PURCHASE_RECEIPT: "Goods received",
  PRODUCTION_CONSUMPTION: "Used in production",
  PRODUCTION_OUTPUT: "Made in production",
  SALE_ONLINE: "Online order",
  SALE_POS: "Counter sale",
  SALE_RETURN: "Returned",
  ORDER_CANCEL_REVERSAL: "Order cancelled",
  WASTAGE: "Wastage",
  EXPIRED: "Expired",
  ADJUSTMENT_IN: "Adjustment (in)",
  ADJUSTMENT_OUT: "Adjustment (out)",
  OPENING_BALANCE: "Opening stock",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
};

export const WASTAGE_LABEL: Record<string, string> = {
  BURNT: "Burnt",
  DAMAGED: "Damaged",
  EXPIRED: "Expired",
  QUALITY_REJECTED: "Failed quality",
  SPILLAGE: "Spilt",
  OVER_PRODUCTION: "Made too many",
  OTHER: "Other",
};

export const UNIT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "KILOGRAM", label: "Kilogram (kg)" },
  { value: "GRAM", label: "Gram (g)" },
  { value: "LITRE", label: "Litre (L)" },
  { value: "MILLILITRE", label: "Millilitre (ml)" },
  { value: "PIECE", label: "Piece (pc)" },
  { value: "PACKET", label: "Packet" },
  { value: "BOX", label: "Box" },
  { value: "DOZEN", label: "Dozen" },
];
