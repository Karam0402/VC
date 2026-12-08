import { ApiError } from "@erp/api-client";
import type { z } from "zod";

export type FieldErrors = Record<string, string>;

export function validate<S extends z.ZodType>(schema: S, input: unknown): { ok: true; data: z.infer<S> } | { ok: false; errors: FieldErrors } {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, data: r.data };
  const errors: FieldErrors = {};
  for (const issue of r.error.issues) errors[issue.path.join(".") || "_"] ??= issue.message;
  return { ok: false, errors };
}

export function apiErrors(e: unknown): FieldErrors {
  if (e instanceof ApiError) {
    const fields = e.fieldErrors();
    return Object.keys(fields).length ? fields : { _: e.message };
  }
  return { _: "Can't reach the store. Check your internet connection and try again." };
}
