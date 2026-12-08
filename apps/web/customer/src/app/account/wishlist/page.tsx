"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useAuth } from "@/components/auth-context";
import { ProductGrid } from "@/components/product-card";
import { api } from "@/lib/api";

export default function WishlistPage() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ["me", "wishlist"], queryFn: api.me.wishlist, enabled: user?.type === "CUSTOMER" });
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold text-choco-700">Wishlist</h1>
      {user?.type !== "CUSTOMER" ? <p className="text-stone-600">Wishlists are for customer accounts.</p> : null}
      {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-stone-100" /> : null}
      {data && !data.length ? (
        <div className="rounded-xl bg-cream-100 p-10 text-center">
          <p>Tap the heart on any item to save it here.</p>
          <Link href="/menu/bakery" className="btn-primary mt-4">
            Browse the bakery
          </Link>
        </div>
      ) : null}
      {data?.length ? <ProductGrid products={data} /> : null}
    </div>
  );
}
