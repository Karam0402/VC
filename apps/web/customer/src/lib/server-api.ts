import "server-only";
import { ApiError, createApi } from "@erp/api-client";
import { notFound } from "next/navigation";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:4000";
/** How long public catalogue responses are reused across visitors. 0 disables caching (tests). */
const REVALIDATE = Number(process.env.CATALOG_REVALIDATE_SECONDS ?? 60);

/**
 * Server-side client for public catalogue data (server components, SEO).
 * Never sends user credentials; responses are cached briefly by Next.
 */
export const serverApi = createApi({
  baseUrl: `${API_ORIGIN}/api/v1`,
  platform: "WEB",
  fetch: (input, init) =>
    fetch(input, { ...init, credentials: undefined, ...(REVALIDATE > 0 ? { next: { revalidate: REVALIDATE } } : { cache: "no-store" }) } as RequestInit),
});

/** Turn API 404s into the Next not-found page. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}
