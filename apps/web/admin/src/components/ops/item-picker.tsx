"use client";
import type { InventoryKind, StockItem } from "@erp/api-client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { inventory, qty } from "@/lib/ops";

/** Search stock items by name or SKU and pick one. */
export function ItemPicker({ label, onPick, exclude = [], kinds }: { label: string; onPick: (item: StockItem) => void; exclude?: string[]; kinds?: InventoryKind[] }) {
  const id = useId();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const found = useQuery({ queryKey: ["stock-pick", q], queryFn: () => inventory.items({ q, pageSize: 20 }), enabled: q.length >= 2 });
  const rows = (found.data?.data ?? []).filter((i) => !exclude.includes(i.id) && (!kinds || kinds.includes(i.kind)));
  return (
    <div className="relative">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input id={id} className="input" type="search" placeholder="Type a name or SKU" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      {q.length >= 2 && text ? (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-stone-200 bg-white shadow-lg" role="listbox" aria-label={`${label} results`}>
          {rows.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                role="option"
                aria-selected={false}
                className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-stone-50"
                onClick={() => {
                  onPick(i);
                  setText("");
                }}
              >
                <span>
                  {i.name} <span className="text-xs text-stone-500">{i.sku}</span>
                </span>
                <span className="text-xs text-stone-500 tabular-nums">{qty(i.available, i.unitLabel)}</span>
              </button>
            </li>
          ))}
          {found.data && rows.length === 0 ? <li className="px-3 py-2 text-sm text-stone-500">No matching items</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
