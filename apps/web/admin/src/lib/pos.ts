"use client";
import type {
  PosCartInput,
  PosCustomer,
  PosProduct,
  PosSale,
} from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "./api";

export const pos = api.pos;

export const METHOD_LABEL: Record<string, string> = {
  CASH: "Cash",
  UPI: "UPI",
  CARD: "Card",
  WALLET: "Wallet",
  OTHER: "Other",
};

/** Rupee strings to whole paise, so tender maths never uses floating point totals. */
export const toPaise = (v: string | number | null | undefined) =>
  Math.round(Number(v || 0) * 100);
export const fromPaise = (p: number) => (p / 100).toFixed(2);

export function useBootstrap() {
  return useQuery({
    queryKey: ["pos-bootstrap"],
    queryFn: pos.bootstrap,
    staleTime: 30_000,
  });
}
export function useCatalog() {
  return useQuery({
    queryKey: ["pos-catalog"],
    queryFn: pos.catalog,
    staleTime: 5 * 60_000,
  });
}

export interface CartAddon {
  addonId: string;
  name: string;
  price: string;
  quantity: number;
}
export interface CartLine {
  key: string;
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  price: string;
  addons: CartAddon[];
  quantity: number;
}
export interface ManualDiscount {
  type: "AMOUNT" | "PERCENT";
  value: string;
  reason: string;
}
export interface Cart {
  lines: CartLine[];
  customer: PosCustomer | null;
  couponCode: string;
  loyaltyPoints: number;
  manualDiscount: ManualDiscount | null;
  heldId: string | null;
  holdLabel: string | null;
}
export const emptyCart = (): Cart => ({
  lines: [],
  customer: null,
  couponCode: "",
  loyaltyPoints: 0,
  manualDiscount: null,
  heldId: null,
  holdLabel: null,
});

const lineKey = (variantId: string, addons: CartAddon[]) =>
  `${variantId}|${addons
    .map((a) => `${a.addonId}x${a.quantity}`)
    .sort()
    .join(",")}`;

export function addLine(
  cart: Cart,
  p: PosProduct,
  variantId: string,
  addons: CartAddon[] = [],
  quantity = 1,
): Cart {
  const v = p.variants.find((x) => x.id === variantId)!;
  const key = lineKey(variantId, addons);
  const existing = cart.lines.find((l) => l.key === key);
  const lines = existing
    ? cart.lines.map((l) =>
        l.key === key
          ? { ...l, quantity: Math.min(999, l.quantity + quantity) }
          : l,
      )
    : [
        ...cart.lines,
        {
          key,
          productId: p.id,
          variantId,
          name: p.name,
          variantName: v.name,
          price: v.price,
          addons,
          quantity,
        },
      ];
  return { ...cart, lines };
}

/** Rebuild a cart from a held bill. Items whose product is no longer on the counter menu are dropped and reported. */
export function cartFromSale(
  sale: PosSale,
  products: PosProduct[],
): { cart: Cart; missing: string[] } {
  const byVariant = new Map(
    products.flatMap((p) => p.variants.map((v) => [v.id, { p, v }] as const)),
  );
  const missing: string[] = [];
  let cart: Cart = {
    ...emptyCart(),
    heldId: sale.id,
    holdLabel: sale.holdLabel,
    couponCode: sale.coupon ?? "",
  };
  for (const i of sale.items) {
    const hit = i.variantId ? byVariant.get(i.variantId) : undefined;
    if (!hit) {
      missing.push(i.productName);
      continue;
    }
    const addons = i.addons.map((a) => ({
      addonId: a.addonId,
      name: a.name,
      price: a.unitPrice,
      quantity: a.quantity,
    }));
    cart = addLine(cart, hit.p, hit.v.id, addons, i.quantity);
  }
  if (sale.customer?.id)
    cart.customer = {
      id: sale.customer.id,
      fullName: sale.customer.name,
      phone: sale.customer.phone,
      loyaltyBalance: 0,
    };
  return { cart, missing };
}

export function cartBody(cart: Cart): PosCartInput {
  return {
    items: cart.lines.map((l) => ({
      variantId: l.variantId,
      quantity: l.quantity,
      addons: l.addons.map((a) => ({
        addonId: a.addonId,
        quantity: a.quantity,
      })),
    })),
    customerId: cart.customer?.id ?? null,
    ...(cart.couponCode ? { couponCode: cart.couponCode } : {}),
    loyaltyPoints: cart.loyaltyPoints,
    ...(cart.manualDiscount ? { manualDiscount: cart.manualDiscount } : {}),
  };
}

/** The cart survives a page reload (power cut, accidental refresh) on this till. */
export function usePersistentCart(userId: string | undefined) {
  const storageKey = `pos-cart:${userId ?? "anon"}`;
  const [cart, setCart] = useState<Cart>(emptyCart);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw)
        setCart({ ...emptyCart(), ...(JSON.parse(raw) as Partial<Cart>) });
    } catch {
      /* ignore a corrupt saved cart */
    }
    setLoaded(true);
  }, [storageKey]);
  useEffect(() => {
    if (loaded) localStorage.setItem(storageKey, JSON.stringify(cart));
  }, [cart, loaded, storageKey]);
  return [cart, setCart] as const;
}

/** Print plain receipt text on the browser's default printer, sized for the roll. */
export function printReceipt(text: string, width: 58 | 80) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const pre = doc.createElement("pre");
  pre.textContent = text;
  const style = doc.createElement("style");
  style.textContent = `@page{size:${width}mm auto;margin:0}body{margin:0}pre{margin:0;padding:2mm;font:${width === 58 ? 9 : 10}pt/1.25 ui-monospace,Menlo,Consolas,monospace;white-space:pre}`;
  doc.head.appendChild(style);
  doc.body.appendChild(pre);
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 60_000);
}
