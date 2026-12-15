/**
 * SQL Server has no JSON column type, so the columns that were JSON (or text arrays) in Postgres
 * are NVARCHAR(MAX) holding JSON text. This Prisma Client extension keeps the app's view of them
 * unchanged:
 *   - on read, the JSON text is parsed back into objects/arrays (also inside include/select),
 *   - on write, objects/arrays given for those columns are stored as JSON text
 *     (also inside nested creates/updates).
 * The generated TypeScript types say `string` for these columns; use toJson()/fromJson() where
 * the compiler needs to be told.
 */
import { Prisma } from "./generated/prisma/client";
import { JSON_FIELDS, RELATIONS } from "./json-fields";

/** Store a value in a JSON text column. Strings that are already JSON are kept as they are. */
export function toJson(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value ?? null);
}

/** Read a JSON text column (accepts already-parsed values, which is what the extension returns). */
export function fromJson<T = unknown>(value: unknown, fallback?: T): T {
  if (value === null || value === undefined) return fallback as T;
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch {
    return (fallback ?? value) as T;
  }
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function parseColumn(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date) && !Prisma.Decimal.isDecimal(v);

function serializeValue(v: unknown): unknown {
  if (v === undefined || v === null || typeof v === "string") return v;
  if (v === Prisma.DbNull || v === Prisma.JsonNull) return null;
  if (isObj(v) && "set" in v && Object.keys(v).length === 1) return { set: serializeValue(v.set) };
  return JSON.stringify(v);
}

/** Serialises JSON columns in one write payload of `model`, recursing into nested writes. */
function serializeData(model: string, data: unknown): void {
  if (Array.isArray(data)) {
    for (const d of data) serializeData(model, d);
    return;
  }
  if (!isObj(data)) return;
  const jsonCols = JSON_FIELDS[model];
  const rels = RELATIONS[model];
  for (const [key, value] of Object.entries(data)) {
    if (jsonCols && key in jsonCols) {
      data[key] = serializeValue(value);
    } else if (rels && key in rels) {
      serializeNested(rels[key]!, value);
    }
  }
}

/** Nested write operations on a relation field: { create, createMany, update, upsert, ... }. */
function serializeNested(model: string, ops: unknown): void {
  if (!isObj(ops)) return;
  const each = (v: unknown, fn: (x: Obj) => void) => (Array.isArray(v) ? v : [v]).forEach((x) => isObj(x) && fn(x));
  if (ops.create !== undefined) serializeData(model, ops.create);
  if (isObj(ops.createMany)) serializeData(model, ops.createMany.data);
  if (ops.connectOrCreate !== undefined) each(ops.connectOrCreate, (x) => serializeData(model, x.create));
  if (ops.update !== undefined) {
    each(ops.update, (x) => {
      if ("data" in x && ("where" in x || Object.keys(x).length === 1)) serializeData(model, x.data);
      else serializeData(model, x);
    });
  }
  if (ops.updateMany !== undefined) each(ops.updateMany, (x) => serializeData(model, x.data));
  if (ops.upsert !== undefined) {
    each(ops.upsert, (x) => {
      serializeData(model, x.create);
      serializeData(model, x.update);
    });
  }
}

function serializeArgs(model: string, operation: string, args: Obj | undefined): void {
  if (!args) return;
  switch (operation) {
    case "create":
    case "createMany":
    case "createManyAndReturn":
    case "update":
    case "updateMany":
    case "updateManyAndReturn":
      serializeData(model, args.data);
      break;
    case "upsert":
      serializeData(model, args.create);
      serializeData(model, args.update);
      break;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const result: Record<string, Record<string, { needs: Record<string, true>; compute: (r: any) => unknown }>> = {};
for (const [model, cols] of Object.entries(JSON_FIELDS)) {
  const fields: (typeof result)[string] = {};
  for (const col of Object.keys(cols)) {
    fields[col] = { needs: { [col]: true }, compute: (r) => parseColumn(r[col]) };
  }
  result[lowerFirst(model)] = fields;
}

export const jsonColumnsExtension = Prisma.defineExtension({
  name: "json-columns",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  result: result as any,
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        serializeArgs(model, operation, args as Obj | undefined);
        return query(args);
      },
    },
  },
});
