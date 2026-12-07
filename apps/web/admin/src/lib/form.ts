import { ApiError } from "@erp/api-client";
import type { z } from "zod";

export type FieldErrors = Record<string, string>;

/** Validate with the same zod schema the API uses. Returns parsed data or field errors. */
export function validate<S extends z.ZodType>(schema: S, input: unknown): { ok: true; data: z.infer<S> } | { ok: false; errors: FieldErrors } {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, data: r.data };
  const errors: FieldErrors = {};
  for (const issue of r.error.issues) errors[issue.path.join(".") || "_"] ??= issue.message;
  return { ok: false, errors };
}

/** Map an API error to form errors: field errors when present, otherwise one message under "_". */
export function apiErrors(e: unknown): FieldErrors {
  if (e instanceof ApiError) {
    const fields = e.fieldErrors();
    return Object.keys(fields).length ? fields : { _: e.message };
  }
  return { _: "Something went wrong. Please check your connection and try again." };
}

/** Only allow same-site relative redirects after sign-in. */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}
