"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "./auth-context";

export function useWishlistIds() {
  const { status, user } = useAuth();
  return useQuery({
    queryKey: ["me", "wishlist"],
    queryFn: () => api.me.wishlist(),
    enabled: status === "signedIn" && user?.type === "CUSTOMER",
    select: (items) => new Set(items.map((i) => i.id)),
  });
}

export function WishlistButton({ productId, productName, className = "" }: { productId: string; productName: string; className?: string }) {
  const { status } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: ids } = useWishlistIds();
  const saved = ids?.has(productId) ?? false;
  const toggle = useMutation({
    mutationFn: () => (saved ? api.me.removeFromWishlist(productId) : api.me.addToWishlist(productId)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["me", "wishlist"] }),
  });
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Save ${productName} to wishlist`}
      disabled={toggle.isPending || status === "loading"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (status !== "signedIn") return router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        toggle.mutate();
      }}
      className={`grid size-9 place-items-center rounded-full bg-white/90 shadow-sm ring-1 ring-stone-200 transition hover:scale-105 ${className}`}
    >
      <svg viewBox="0 0 24 24" className={`size-5 ${saved ? "fill-brand-500 stroke-brand-500" : "fill-none stroke-stone-600"}`} strokeWidth={2} aria-hidden>
        <path d="M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.3 5 6.8 5c2 0 3.6 1.1 4.2 2.5h2C13.6 6.1 15.2 5 17.2 5c3.5 0 5.6 3.6 4.3 6.8C19.5 16.4 12 21 12 21z" />
      </svg>
    </button>
  );
}
