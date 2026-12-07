"use client";
import { updateProfileSchema } from "@erp/validation";
import { formatPhone } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/components/auth-context";
import { Field, FormError } from "@/components/field";
import { ProductGrid } from "@/components/product-card";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

function ProfileForm() {
  const qc = useQueryClient();
  const { reload } = useAuth();
  const welcome = useSearchParams().get("welcome") === "1";
  const { data: profile } = useQuery({ queryKey: ["me", "profile"], queryFn: api.me.profile });
  const [form, setForm] = useState({ fullName: "", email: "", dateOfBirth: "", anniversaryDate: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile)
      setForm({
        fullName: profile.fullName ?? "",
        email: profile.email ?? "",
        dateOfBirth: profile.dateOfBirth?.slice(0, 10) ?? "",
        anniversaryDate: profile.anniversaryDate?.slice(0, 10) ?? "",
      });
  }, [profile]);

  const save = useMutation({
    mutationFn: (body: Parameters<typeof api.me.updateProfile>[0]) => api.me.updateProfile(body),
    onSuccess: async () => {
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ["me", "profile"] });
      await reload();
    },
    onError: (e) => setErrors(apiErrors(e)),
  });

  if (!profile) return <div className="h-64 animate-pulse rounded-2xl bg-stone-100" />;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => (setSaved(false), setForm({ ...form, [k]: e.target.value }));

  return (
    <form
      className="card space-y-4 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        const v = validate(updateProfileSchema, {
          fullName: form.fullName,
          email: form.email || null,
          dateOfBirth: form.dateOfBirth || null,
          anniversaryDate: form.anniversaryDate || null,
        });
        if (!v.ok) return setErrors(v.errors);
        setErrors({});
        save.mutate(v.data);
      }}
    >
      {welcome && !profile.fullName ? <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-800">Welcome! Tell us your name so we know who the cake is for.</p> : null}
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold text-choco-700">My profile</h1>
        <p className="rounded-full bg-cream-200 px-3 py-1 text-sm font-semibold text-choco-700" data-testid="points">
          {profile.loyaltyBalance} points
        </p>
      </div>
      <FormError message={errors._} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="fullName" label="Full name" value={form.fullName} onChange={set("fullName")} error={errors.fullName} />
        <Field id="phone" label="Mobile number" value={formatPhone(profile.phone)} disabled hint={profile.phoneVerified ? "Verified" : "Not verified"} />
        <Field id="email" label="Email" type="email" value={form.email} onChange={set("email")} error={errors.email} hint={profile.email && !profile.emailVerified ? "Not verified yet" : undefined} />
        <div />
        <Field id="dob" label="Birthday" type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} error={errors.dateOfBirth} hint="We send a treat on your birthday." />
        <Field id="anniv" label="Anniversary" type="date" value={form.anniversaryDate} onChange={set("anniversaryDate")} error={errors.anniversaryDate} />
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save changes"}
        </button>
        {saved ? (
          <span className="text-sm text-veg" role="status">
            Saved
          </span>
        ) : null}
      </div>
    </form>
  );
}

/** Promotional messages on or off. Saved straight away; order updates are not affected. */
function OffersSwitch() {
  const qc = useQueryClient();
  const { data: profile } = useQuery({ queryKey: ["me", "profile"], queryFn: api.me.profile });
  const toggle = useMutation({
    mutationFn: (promoOptIn: boolean) => api.me.updateProfile({ promoOptIn }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "profile"] }),
  });
  if (!profile) return null;
  const on = toggle.isPending ? toggle.variables : profile.promoOptIn;
  return (
    <section className="card flex items-start gap-4 p-6">
      <div className="flex-1">
        <h2 className="font-semibold text-choco-700" id="offers-label">
          Offers and new arrivals
        </h2>
        <p className="text-sm text-stone-600" id="offers-help">
          Occasional messages about deals and new cakes. Order updates are always sent.
        </p>
        {toggle.isError ? (
          <p className="mt-1 text-sm text-red-700" role="alert">
            Couldn&apos;t change this. Please try again.
          </p>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby="offers-label"
        aria-describedby="offers-help"
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(!on)}
        data-testid="offers-switch"
        className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-brand-600" : "bg-stone-400"}`}
      >
        <span aria-hidden className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition ${on ? "translate-x-5" : ""}`} />
      </button>
    </section>
  );
}

function RecentlyViewed() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["me", "recent"], queryFn: api.me.recentlyViewed });
  if (!data?.length) return null;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-semibold text-choco-700">Recently viewed</h2>
        <button type="button" className="text-sm text-stone-500 hover:underline" onClick={async () => (await api.me.clearRecentlyViewed(), qc.invalidateQueries({ queryKey: ["me", "recent"] }))}>
          Clear
        </button>
      </div>
      <ProductGrid products={data.slice(0, 10)} />
    </section>
  );
}

export default function AccountPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-8">
      <Suspense>
        <ProfileForm />
      </Suspense>
      {user?.type === "CUSTOMER" ? <OffersSwitch /> : null}
      {user?.type === "CUSTOMER" ? <RecentlyViewed /> : null}
    </div>
  );
}
