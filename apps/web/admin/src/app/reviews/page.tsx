"use client";
import { formatDateTime, type AdminReview } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, PageHeader, Pager, Pill, Skeleton } from "@/components/ui";
import { admin } from "@/lib/api";

const TABS = [
  { key: "PENDING", label: "Waiting" },
  { key: "APPROVED", label: "Published" },
  { key: "REJECTED", label: "Hidden" },
] as const;

function Stars({ n }: { n: number }) {
  return (
    <span aria-label={`${n} out of 5 stars`} className="text-amber-600">
      {"★".repeat(n)}
      <span className="text-stone-300">{"★".repeat(5 - n)}</span>
    </span>
  );
}

function ReviewCard({ r, onDone }: { r: AdminReview; onDone: () => void }) {
  const [reply, setReply] = useState(r.adminReply ?? "");
  const m = useMutation({ mutationFn: (body: Parameters<typeof admin.reviews.moderate>[1]) => admin.reviews.moderate(r.id, body), onSuccess: onDone });
  return (
    <li className="card p-4 text-sm" data-testid="review-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <Stars n={r.rating} /> <span className="font-semibold">{r.product.name}</span>
        </p>
        <span className="text-xs text-stone-500">
          {r.user.fullName ?? "Customer"} · {formatDateTime(r.createdAt)}
        </span>
      </div>
      {r.title ? <p className="mt-2 font-medium">{r.title}</p> : null}
      {r.comment ? <p className="mt-1 whitespace-pre-line text-stone-700">{r.comment}</p> : <p className="mt-1 text-stone-500">No comment.</p>}
      <label className="label mt-3" htmlFor={`reply-${r.id}`}>
        Reply from the store (shown under the review)
      </label>
      <textarea id={`reply-${r.id}`} className="input" rows={2} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} />
      <ErrorText error={m.error} />
      <div className="mt-2 flex flex-wrap gap-2">
        {r.status !== "APPROVED" ? (
          <button type="button" className="btn-primary" disabled={m.isPending} onClick={() => m.mutate({ status: "APPROVED", adminReply: reply.trim() || null })}>
            Publish
          </button>
        ) : null}
        {r.status !== "REJECTED" ? (
          <button type="button" className="btn-outline" disabled={m.isPending} onClick={() => m.mutate({ status: "REJECTED", adminReply: reply.trim() || null })}>
            Hide
          </button>
        ) : null}
        {(r.adminReply ?? "") !== reply.trim() ? (
          <button type="button" className="btn-ghost" disabled={m.isPending} onClick={() => m.mutate({ adminReply: reply.trim() || null })}>
            Save reply only
          </button>
        ) : null}
        {r.status === "APPROVED" ? <Pill tone="green">Published</Pill> : null}
      </div>
    </li>
  );
}

export default function ReviewsPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.REVIEWS_MODERATE);
  const [status, setStatus] = useState<(typeof TABS)[number]["key"]>("PENDING");
  const [page, setPage] = useState(1);
  const list = useQuery({ queryKey: ["admin-reviews", status, page], queryFn: () => admin.reviews.list({ status, page, pageSize: 20 }), placeholderData: keepPreviousData, enabled: allowed });
  if (!allowed) return <NoAccess />;
  return (
    <>
      <PageHeader title="Reviews" sub="New reviews stay hidden until you publish them." />
      <div className="mb-4 flex gap-1" role="tablist" aria-label="Review status">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={status === t.key}
            className={`chip ${status === t.key ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300 bg-white"}`}
            onClick={() => {
              setStatus(t.key);
              setPage(1);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <ErrorText error={list.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : (
        <>
          {list.data?.data.length === 0 ? (
            <div className="card">
              <Empty>Nothing here.</Empty>
            </div>
          ) : null}
          <ul className="space-y-3">
            {list.data?.data.map((r) => (
              <ReviewCard key={r.id} r={r} onDone={() => qc.invalidateQueries({ queryKey: ["admin-reviews"] })} />
            ))}
          </ul>
          {list.data ? <Pager page={page} totalPages={list.data.meta.totalPages} onPage={setPage} /> : null}
        </>
      )}
    </>
  );
}
