"use client";
import { ApiError, type Cart } from "@erp/api-client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useAuth } from "./auth-context";

export const CART_KEY = ["cart"] as const;

/** The server-side cart, shared by the header badge, product pages, cart and checkout. */
export function useCart() {
  const { status } = useAuth();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: CART_KEY, queryFn: api.cart.get, enabled: status !== "loading", staleTime: 10_000 });

  // Signing in merges the guest cart into the account: fetch it again when the session changes.
  const last = useRef(status);
  useEffect(() => {
    if (last.current !== status && status !== "loading") void qc.invalidateQueries({ queryKey: CART_KEY });
    last.current = status;
  }, [status, qc]);

  const set = (cart: Cart) => qc.setQueryData(CART_KEY, cart);
  const add = useMutation({ mutationFn: api.cart.add, onSuccess: set });
  const update = useMutation({ mutationFn: ({ id, quantity }: { id: string; quantity: number }) => api.cart.update(id, quantity), onSuccess: set });
  const remove = useMutation({ mutationFn: api.cart.remove, onSuccess: set });
  const applyCoupon = useMutation({ mutationFn: api.cart.applyCoupon, onSuccess: set });
  const removeCoupon = useMutation({ mutationFn: api.cart.removeCoupon, onSuccess: set });
  return { cart: query.data, isLoading: query.isLoading, refetch: query.refetch, add, update, remove, applyCoupon, removeCoupon };
}

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "Something went wrong. Please check your connection and try again.";
}

export function CartBadge() {
  const { cart } = useCart();
  const n = cart?.itemCount ?? 0;
  return (
    <Link href="/cart" className="btn-ghost relative" data-testid="cart-link">
      <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 6h15l-1.5 9h-12L6 6Zm0 0L5 3H2m6 18a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm10 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {/* The link reads "Cart, 2 items": the word is visible on wide screens, the count is for screen readers. */}
      <span className="sr-only lg:not-sr-only">Cart</span>
      <span className="sr-only">{`, ${n} item${n === 1 ? "" : "s"}`}</span>
      {n > 0 ? (
        <span aria-hidden className="absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-brand-700 px-1 text-xs font-bold text-white" data-testid="cart-count">
          {n}
        </span>
      ) : null}
    </Link>
  );
}
