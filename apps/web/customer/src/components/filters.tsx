"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

const SORTS = [
  { value: "", label: "Recommended" },
  { value: "popular", label: "Popular" },
  { value: "rating", label: "Top rated" },
  { value: "price", label: "Price: low to high" },
  { value: "-price", label: "Price: high to low" },
  { value: "new", label: "Newest" },
];
const DIETS = [
  { value: "VEG", label: "Veg" },
  { value: "EGG", label: "Egg" },
  { value: "NON_VEG", label: "Non-veg" },
  { value: "VEGAN", label: "Vegan" },
];
const PRICE_BANDS = [
  { value: "", label: "Any price" },
  { value: "0-300", label: "Under ₹300" },
  { value: "300-700", label: "₹300 to ₹700" },
  { value: "700-1500", label: "₹700 to ₹1,500" },
  { value: "1500-", label: "Above ₹1,500" },
];

export function Filters({ total }: { total: number }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();

  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) (v ? next.set(k, v) : next.delete(k));
    next.delete("page");
    start(() => router.push(`${path}?${next.toString()}`, { scroll: false }));
  };
  const band = [params.get("minPrice") ?? "", params.get("maxPrice") ?? ""].join("-");
  const diet = params.get("diet");

  return (
    <div className={`flex flex-wrap items-center gap-2 ${pending ? "opacity-60" : ""}`}>
      <span className="mr-2 text-sm text-stone-500" aria-live="polite">
        {total} {total === 1 ? "item" : "items"}
      </span>
      {DIETS.map((d) => (
        <button key={d.value} type="button" aria-pressed={diet === d.value} onClick={() => set({ diet: diet === d.value ? null : d.value })} className={`chip ${diet === d.value ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`}>
          {d.label}
        </button>
      ))}
      <select aria-label="Price" className="input w-auto py-1.5" value={PRICE_BANDS.some((b) => b.value === band) ? band : ""} onChange={(e) => {
        const [min, max] = e.target.value.split("-");
        set({ minPrice: min || null, maxPrice: max || null });
      }}>
        {PRICE_BANDS.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label}
          </option>
        ))}
      </select>
      <select aria-label="Sort by" className="input ml-auto w-auto py-1.5" value={params.get("sort") ?? ""} onChange={(e) => set({ sort: e.target.value || null })}>
        {SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </div>
  );
}
