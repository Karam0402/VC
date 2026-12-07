import { formatINR } from "@erp/api-client";

export function Price({ selling, mrp, from = false, size = "md" }: { selling: string | null; mrp?: string | null; from?: boolean; size?: "md" | "lg" }) {
  if (!selling) return null;
  const off = mrp && Number(mrp) > Number(selling) ? Math.round(((Number(mrp) - Number(selling)) / Number(mrp)) * 100) : 0;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      <span className={size === "lg" ? "text-2xl font-bold" : "font-semibold"}>
        {from ? <span className="mr-1 text-xs font-normal text-stone-500">from</span> : null}
        {formatINR(selling)}
      </span>
      {off > 0 ? (
        <>
          <span className="text-sm text-stone-400 line-through">{formatINR(mrp)}</span>
          <span className="text-xs font-semibold text-veg">{off}% off</span>
        </>
      ) : null}
    </span>
  );
}
