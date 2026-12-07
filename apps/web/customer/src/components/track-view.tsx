"use client";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { useAuth } from "./auth-context";

/**
 * Product pages are rendered on the server without the visitor's session, so the
 * recently-viewed list is updated from the browser for signed-in customers.
 */
export function TrackView({ slug }: { slug: string }) {
  const { status, user } = useAuth();
  useEffect(() => {
    if (status === "signedIn" && user?.type === "CUSTOMER") void api.catalog.product(slug).catch(() => undefined);
  }, [status, user, slug]);
  return null;
}
