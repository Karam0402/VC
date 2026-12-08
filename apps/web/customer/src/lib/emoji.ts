/** Placeholder art for categories and products that have no photo yet. */
const RULES: Array<[RegExp, string]> = [
  [/cheesecake|pastr/i, "🍰"],
  [/cupcake/i, "🧁"],
  [/cake|truffle|fresh cream|gateau/i, "🎂"],
  [/cookie|biscuit/i, "🍪"],
  [/bread|loaf|bun/i, "🍞"],
  [/chocolate|truffle/i, "🍫"],
  [/donut|doughnut/i, "🍩"],
  [/pizza/i, "🍕"],
  [/burger/i, "🍔"],
  [/sandwich/i, "🥪"],
  [/pasta/i, "🍝"],
  [/momo|dumpling/i, "🥟"],
  [/chinese|noodle/i, "🍜"],
  [/snack|puff|samosa/i, "🥐"],
  [/fast food|fries/i, "🍟"],
  [/combo|meal/i, "🍱"],
  [/beverage|drink|juice|shake|coffee|tea/i, "🥤"],
];

export function foodEmoji(name: string, catalogType?: string): string {
  for (const [re, e] of RULES) if (re.test(name)) return e;
  return catalogType === "FOOD" ? "🍽️" : "🥐";
}

/** Soft background per tile, stable for a given name. */
const TINTS = ["bg-amber-50", "bg-orange-50", "bg-rose-50", "bg-lime-50", "bg-sky-50", "bg-violet-50", "bg-emerald-50", "bg-yellow-50"];
export function tint(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  return TINTS[Math.abs(h) % TINTS.length]!;
}
