import { ApiError, type Cart } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "./api";
import { useAuth } from "./auth";

export const CART_KEY = ["cart"] as const;

/** The server-side cart (same cart as on the website once signed in). */
export function useCart() {
  const { status } = useAuth();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: CART_KEY, queryFn: api.cart.get, enabled: status !== "loading", staleTime: 10_000 });

  // Signing in merges the guest cart into the account.
  const last = useRef(status);
  useEffect(() => {
    if (last.current !== status && status !== "loading") void qc.invalidateQueries({ queryKey: CART_KEY });
    last.current = status;
  }, [status, qc]);

  const set = (cart: Cart) => qc.setQueryData(CART_KEY, cart);
  return {
    cart: query.data,
    isLoading: query.isLoading,
    refetch: query.refetch,
    isRefetching: query.isRefetching,
    add: useMutation({ mutationFn: api.cart.add, onSuccess: set }),
    update: useMutation({ mutationFn: ({ id, quantity }: { id: string; quantity: number }) => api.cart.update(id, quantity), onSuccess: set }),
    remove: useMutation({ mutationFn: api.cart.remove, onSuccess: set }),
    applyCoupon: useMutation({ mutationFn: api.cart.applyCoupon, onSuccess: set }),
    removeCoupon: useMutation({ mutationFn: api.cart.removeCoupon, onSuccess: set }),
  };
}

export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "Something went wrong. Check your connection and try again.";
}
