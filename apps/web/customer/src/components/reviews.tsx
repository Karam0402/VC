import type { Review } from "@erp/api-client";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export function Reviews({ reviews, distribution, average, count }: { reviews: Review[]; distribution: Record<string, number>; average: number; count: number }) {
  return (
    <section className="space-y-4" aria-labelledby="reviews-h">
      <h2 id="reviews-h" className="font-display text-xl font-semibold text-choco-700">
        Reviews
      </h2>
      {count === 0 ? (
        <p className="text-sm text-stone-600">No reviews yet. Customers who order this can review it after delivery.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-[220px_1fr]">
          <div>
            <p className="text-4xl font-bold">{average.toFixed(1)}</p>
            <p className="text-sm text-stone-500">{count} verified reviews</p>
            <ul className="mt-3 space-y-1">
              {[5, 4, 3, 2, 1].map((s) => {
                const n = distribution[String(s)] ?? 0;
                return (
                  <li key={s} className="flex items-center gap-2 text-xs">
                    <span className="w-6">{s}★</span>
                    <span className="h-2 flex-1 overflow-hidden rounded bg-stone-100">
                      <span className="block h-full bg-brand-400" style={{ width: `${count ? (n / count) * 100 : 0}%` }} />
                    </span>
                    <span className="w-6 text-right text-stone-500">{n}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <ul className="space-y-4">
            {reviews.map((r) => (
              <li key={r.id} className="border-b border-stone-100 pb-4">
                <p className="text-sm">
                  <span className="rounded bg-veg px-1.5 py-0.5 text-xs font-semibold text-white">{r.rating}★</span>
                  {r.title ? <span className="ml-2 font-semibold">{r.title}</span> : null}
                </p>
                {r.comment ? <p className="mt-1 text-sm text-stone-700">{r.comment}</p> : null}
                {r.imageUrls.length ? (
                  <div className="mt-2 flex gap-2">
                    {r.imageUrls.map((u) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={u} src={u} alt="Customer photo" className="size-16 rounded object-cover" loading="lazy" />
                    ))}
                  </div>
                ) : null}
                <p className="mt-1 text-xs text-stone-500">
                  {r.customerName} · Verified purchase · {dateFmt.format(new Date(r.createdAt))}
                </p>
                {r.adminReply ? <p className="mt-2 rounded bg-cream-100 p-2 text-sm">Reply from the store: {r.adminReply}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
