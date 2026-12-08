"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/lib/api";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const TYPE_LABEL: Record<string, string> = { EARN: "Earned", REDEEM: "Redeemed", EXPIRE: "Expired", REFERRAL_BONUS: "Referral bonus", ADJUSTMENT: "Adjustment", REVERSAL: "Reversed" };

export default function RewardsPage() {
  const [page, setPage] = useState(1);
  const loyalty = useQuery({ queryKey: ["me", "loyalty", page], queryFn: () => api.me.loyalty(page) });
  const referral = useQuery({ queryKey: ["me", "referral"], queryFn: api.me.referral });
  const [copied, setCopied] = useState(false);
  const shareUrl = referral.data ? `${typeof window === "undefined" ? "" : window.location.origin}/login?ref=${referral.data.code}` : "";

  return (
    <div className="space-y-8">
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 p-6 text-white">
          <p className="text-sm text-white/80">Reward points</p>
          <p className="mt-1 text-4xl font-bold" data-testid="balance">
            {loyalty.data?.data.balance ?? "…"}
          </p>
          <p className="mt-2 text-sm text-white/80">Use points at checkout on your next order.</p>
        </div>
        {referral.data ? (
          <div className="card space-y-3 p-6">
            <p className="font-semibold">Invite friends</p>
            <p className="text-sm text-stone-600">
              {referral.data.bonusPoints > 0 ? `You get ${referral.data.bonusPoints} points when a friend you invite places their first order.` : "Share your code with friends."}
            </p>
            <div className="flex items-center gap-2">
              <code className="rounded bg-cream-200 px-3 py-2 font-mono text-lg font-bold tracking-widest" data-testid="referral-code">
                {referral.data.code}
              </code>
              <button
                type="button"
                className="btn-outline"
                onClick={async () => {
                  if (navigator.share) await navigator.share({ title: "Join me", text: `Use my code ${referral.data!.code}`, url: shareUrl }).catch(() => undefined);
                  else {
                    await navigator.clipboard.writeText(shareUrl);
                    setCopied(true);
                  }
                }}
              >
                {copied ? "Link copied" : "Share"}
              </button>
            </div>
            <p className="text-xs text-stone-500">
              {referral.data.friends.length} friends joined · {referral.data.pointsEarned} points earned
            </p>
          </div>
        ) : null}
      </section>
      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold text-choco-700">Points history</h2>
        {loyalty.data && !loyalty.data.data.transactions.length ? <p className="text-sm text-stone-600">No points activity yet. You earn points on every order.</p> : null}
        <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200">
          {loyalty.data?.data.transactions.map((t) => (
            <li key={t.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <span>
                <span className="font-medium">{TYPE_LABEL[t.type] ?? t.type}</span>
                {t.note ? <span className="text-stone-500"> · {t.note}</span> : null}
                <span className="block text-xs text-stone-500">{dateFmt.format(new Date(t.createdAt))}</span>
              </span>
              <span className={`font-semibold tabular-nums ${t.points < 0 ? "text-red-700" : "text-veg"}`}>
                {t.points > 0 ? "+" : ""}
                {t.points}
              </span>
            </li>
          ))}
        </ul>
        {loyalty.data && loyalty.data.meta.totalPages > 1 ? (
          <div className="flex gap-2">
            <button type="button" className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button type="button" className="btn-outline" disabled={page >= loyalty.data.meta.totalPages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
