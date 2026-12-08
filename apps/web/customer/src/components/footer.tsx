import Link from "next/link";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

const COLS = [
  { title: "Shop", links: [["/menu/bakery", "Bakery menu"], ["/menu/food", "Food menu"], ["/cakes/custom", "Design your cake"]] },
  { title: "Your account", links: [["/account", "My account"], ["/account/addresses", "Saved addresses"], ["/account/rewards", "Rewards & referrals"]] },
] as const;

export function Footer() {
  return (
    <footer className="mt-20 bg-ink-900 text-white/70">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 text-sm sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
        <div className="max-w-sm">
          <p className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-white">
            <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-600 text-base">
              {STORE_NAME.slice(0, 1)}
            </span>
            {STORE_NAME}
          </p>
          <p className="mt-4 leading-relaxed">Fresh cakes, bakes and meals, made to order. Delivered to your door or ready for pickup.</p>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <p className="mb-4 text-xs font-semibold tracking-[0.08em] text-white uppercase">{c.title}</p>
            <ul className="space-y-2.5">
              {c.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="transition hover:text-white">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-white/55">
          © {new Date().getFullYear()} {STORE_NAME}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
