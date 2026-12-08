"use client";
import { formatDateTime, type AdminBanner } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { bannerSchema, updateBannerSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { ImageInput } from "@/components/image-input";
import { NoAccess } from "@/components/shell";
import { Empty, ErrorText, Modal, PageHeader, Pill, Skeleton, Toggle } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

const PLACEMENT: Record<AdminBanner["placement"], string> = { HOME_HERO: "Home page, large", HOME_STRIP: "Home page, strip", CATEGORY: "Category pages", FESTIVAL: "Festival section" };
const LINK: Record<NonNullable<AdminBanner["linkType"]>, string> = { PRODUCT: "Product (slug)", CATEGORY: "Category (slug)", COUPON: "Coupon code", URL: "Web address" };

interface Draft {
  title: string;
  subtitle: string;
  imageUrl: string | null;
  mobileImageUrl: string | null;
  placement: AdminBanner["placement"];
  linkType: "" | NonNullable<AdminBanner["linkType"]>;
  linkValue: string;
  startsAt: string;
  endsAt: string;
  displayOrder: string;
  isActive: boolean;
}
const empty: Draft = { title: "", subtitle: "", imageUrl: null, mobileImageUrl: null, placement: "HOME_HERO", linkType: "", linkValue: "", startsAt: "", endsAt: "", displayOrder: "0", isActive: true };

/** datetime-local (IST wall clock) <-> ISO. */
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(`${v}:00+05:30`).toISOString() : null);

function liveState(b: AdminBanner): { label: string; tone: "green" | "stone" | "amber" } {
  const now = Date.now();
  if (!b.isActive) return { label: "Off", tone: "stone" };
  if (b.startsAt && new Date(b.startsAt).getTime() > now) return { label: "Scheduled", tone: "amber" };
  if (b.endsAt && new Date(b.endsAt).getTime() < now) return { label: "Ended", tone: "stone" };
  return { label: "Live", tone: "green" };
}

export default function BannersPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const allowed = can(PERMISSIONS.BANNERS_MANAGE);
  const list = useQuery({ queryKey: ["admin-banners"], queryFn: admin.banners.list, enabled: allowed });
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [toDelete, setToDelete] = useState<AdminBanner | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-banners"] });

  const save = useMutation({
    mutationFn: async ({ id, draft: d }: { id: string | null; draft: Draft }) => {
      const body = {
        title: d.title,
        subtitle: d.subtitle.trim() || null,
        imageUrl: d.imageUrl ?? "",
        mobileImageUrl: d.mobileImageUrl,
        placement: d.placement,
        linkType: d.linkType || null,
        linkValue: d.linkType ? d.linkValue.trim() || null : null,
        startsAt: fromLocal(d.startsAt),
        endsAt: fromLocal(d.endsAt),
        displayOrder: Number(d.displayOrder) || 0,
        isActive: d.isActive,
      };
      const r = validate(id ? updateBannerSchema : bannerSchema, body);
      if (!r.ok) throw r.errors;
      return id ? admin.banners.update(id, r.data) : admin.banners.create(r.data);
    },
    onSuccess: () => {
      setEditing(null);
      return refresh();
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const toggle = useMutation({ mutationFn: (b: AdminBanner) => admin.banners.update(b.id, { isActive: !b.isActive }), onSettled: refresh });
  const remove = useMutation({
    mutationFn: (id: string) => admin.banners.remove(id),
    onSuccess: () => {
      setToDelete(null);
      return refresh();
    },
  });

  if (!allowed) return <NoAccess />;
  const d = editing?.draft;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => editing && setEditing({ ...editing, draft: { ...editing.draft, [k]: v } });
  const open = (b?: AdminBanner) => {
    setErrors({});
    setEditing({
      id: b?.id ?? null,
      draft: b
        ? { title: b.title, subtitle: b.subtitle ?? "", imageUrl: b.imageUrl, mobileImageUrl: b.mobileImageUrl, placement: b.placement, linkType: b.linkType ?? "", linkValue: b.linkValue ?? "", startsAt: toLocal(b.startsAt), endsAt: toLocal(b.endsAt), displayOrder: String(b.displayOrder), isActive: b.isActive }
        : empty,
    });
  };

  return (
    <>
      <PageHeader title="Banners" sub="Promotions on the website and app. Times are India time.">
        <button type="button" className="btn-primary" onClick={() => open()}>
          New banner
        </button>
      </PageHeader>
      <ErrorText error={list.error ?? toggle.error} />
      {list.isPending ? (
        <Skeleton h="h-80" />
      ) : list.data?.length === 0 ? (
        <div className="card">
          <Empty>No banners yet.</Empty>
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.data?.map((b) => {
            const s = liveState(b);
            return (
              <li key={b.id} className="card overflow-hidden" data-testid="banner-card">
                <img src={b.imageUrl} alt="" className="aspect-[16/7] w-full object-cover" />
                <div className="space-y-1 p-4 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">{b.title}</p>
                    <Pill tone={s.tone}>{s.label}</Pill>
                  </div>
                  <p className="text-stone-600">{PLACEMENT[b.placement]}</p>
                  {b.startsAt || b.endsAt ? (
                    <p className="text-xs text-stone-500">
                      {b.startsAt ? `From ${formatDateTime(b.startsAt)}` : ""} {b.endsAt ? `until ${formatDateTime(b.endsAt)}` : ""}
                    </p>
                  ) : null}
                  <div className="flex items-center justify-between pt-2">
                    <Toggle checked={b.isActive} label={b.isActive ? "On" : "Off"} onChange={() => toggle.mutate(b)} disabled={toggle.isPending} />
                    <span>
                      <button type="button" className="btn-ghost" onClick={() => open(b)}>
                        Edit
                      </button>
                      <button type="button" className="btn-ghost text-red-700" onClick={() => setToDelete(b)}>
                        Delete
                      </button>
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={!!editing} wide title={editing?.id ? "Edit banner" : "New banner"} onClose={() => setEditing(null)}>
        {d ? (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (editing) save.mutate(editing);
            }}
          >
            <Field id="b-title" label="Title" required value={d.title} onChange={(e) => set("title", e.target.value)} error={errors.title} maxLength={80} />
            <Field id="b-sub" label="Subtitle" value={d.subtitle} onChange={(e) => set("subtitle", e.target.value)} error={errors.subtitle} maxLength={160} />
            <div className="grid gap-3 md:grid-cols-2">
              <ImageInput id="b-img" label="Image (wide)" purpose="BANNER" value={d.imageUrl} onChange={(u) => set("imageUrl", u)} error={errors.imageUrl ? "Upload an image" : undefined} hint="About 1600 × 700 px." />
              <ImageInput id="b-mimg" label="Phone image (optional)" purpose="BANNER" value={d.mobileImageUrl} onChange={(u) => set("mobileImageUrl", u)} error={errors.mobileImageUrl} hint="About 800 × 800 px." />
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Field id="b-place" label="Where" error={errors.placement}>
                <select id="b-place" className="input" value={d.placement} onChange={(e) => set("placement", e.target.value as Draft["placement"])}>
                  {Object.entries(PLACEMENT).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="b-ltype" label="Opens" error={errors.linkType}>
                <select id="b-ltype" className="input" value={d.linkType} onChange={(e) => set("linkType", e.target.value as Draft["linkType"])}>
                  <option value="">Nothing</option>
                  {Object.entries(LINK).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              {d.linkType ? <Field id="b-lval" label={LINK[d.linkType]} value={d.linkValue} onChange={(e) => set("linkValue", e.target.value)} error={errors.linkValue} /> : null}
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Field id="b-start" label="Starts" type="datetime-local" value={d.startsAt} onChange={(e) => set("startsAt", e.target.value)} error={errors.startsAt} />
              <Field id="b-end" label="Ends" type="datetime-local" value={d.endsAt} onChange={(e) => set("endsAt", e.target.value)} error={errors.endsAt} />
              <Field id="b-order" label="Display order" type="number" min={0} value={d.displayOrder} onChange={(e) => set("displayOrder", e.target.value)} error={errors.displayOrder} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-brand-600" checked={d.isActive} onChange={(e) => set("isActive", e.target.checked)} /> On
            </label>
            <FormError message={errors._} />
            <button type="submit" className="btn-primary" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save banner"}
            </button>
          </form>
        ) : null}
      </Modal>
      <Modal open={!!toDelete} title="Delete banner?" onClose={() => setToDelete(null)}>
        <p className="mb-3 text-sm text-stone-600">“{toDelete?.title}” is removed from the website and app.</p>
        <ErrorText error={remove.error} />
        <button type="button" className="btn-danger" disabled={remove.isPending} onClick={() => toDelete && remove.mutate(toDelete.id)}>
          Delete banner
        </button>
      </Modal>
    </>
  );
}
