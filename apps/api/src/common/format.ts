import type { Prisma } from "@erp/database";

type Dec = Prisma.Decimal | null | undefined;

/** API money format: string with 2 decimals ("249.00"), never a float. */
export function money(value: Dec): string | null {
  return value == null ? null : value.toFixed(2);
}

export function moneyOrZero(value: Dec): string {
  return value == null ? "0.00" : value.toFixed(2);
}

export function pageMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

/** Suffix used to free unique slugs/SKUs when a row is soft deleted. */
export function tombstone(value: string, max: number): string {
  const suffix = `~del-${Date.now().toString(36)}`;
  return `${value.slice(0, max - suffix.length)}${suffix}`;
}
