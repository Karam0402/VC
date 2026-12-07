"use client";
import { formatDay, formatINR, type StoreSettings } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { branchDeliverySettingsSchema, deliveryRuleSchema, deliverySlotSchema, holidaySchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { ErrorText, PageHeader, Pill, Skeleton, Toggle } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const KEY = ["admin-store"];

function useStoreSaved() {
  const qc = useQueryClient();
  return (s: StoreSettings) => qc.setQueryData(KEY, s);
}

function Saved({ show }: { show: boolean }) {
  return show ? (
    <span role="status" className="text-sm text-green-800">
      Saved
    </span>
  ) : null;
}

function DeliverySettings({ s, canEdit }: { s: StoreSettings; canEdit: boolean }) {
  const saved = useStoreSaved();
  const [d, setD] = useState({
    latitude: s.latitude ?? "",
    longitude: s.longitude ?? "",
    acceptsOnlineOrders: s.acceptsOnlineOrders,
    deliveryEnabled: s.deliveryEnabled,
    pickupEnabled: s.pickupEnabled,
    deliveryRadiusKm: s.deliveryRadiusKm,
    minOrderValue: s.minOrderValue,
    freeDeliveryAbove: s.freeDeliveryAbove ?? "",
    pickupLeadMinutes: String(s.pickupLeadMinutes),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [ok, setOk] = useState(false);
  const m = useMutation({
    mutationFn: (body: Parameters<typeof admin.store.update>[0]) => admin.store.update(body),
    onSuccess: (s) => {
      saved(s);
      setOk(true);
    },
    onError: (e) => setErrors(apiErrors(e)),
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setOk(false);
    setD({ ...d, [k]: v });
  };
  const pinFromDevice = () =>
    navigator.geolocation?.getCurrentPosition((p) => setD({ ...d, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) }));

  return (
    <form
      className="card space-y-4 p-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const r = validate(branchDeliverySettingsSchema, {
          ...(d.latitude && d.longitude ? { latitude: Number(d.latitude), longitude: Number(d.longitude) } : {}),
          acceptsOnlineOrders: d.acceptsOnlineOrders,
          deliveryEnabled: d.deliveryEnabled,
          pickupEnabled: d.pickupEnabled,
          deliveryRadiusKm: Number(d.deliveryRadiusKm),
          minOrderValue: d.minOrderValue.trim() || "0",
          freeDeliveryAbove: d.freeDeliveryAbove.trim() || null,
          pickupLeadMinutes: Number(d.pickupLeadMinutes),
        });
        if (!r.ok) return setErrors(r.errors);
        setErrors({});
        m.mutate(r.data);
      }}
    >
      <h2 className="font-semibold">Online ordering</h2>
      <fieldset disabled={!canEdit} className="space-y-4">
        <div className="flex flex-wrap gap-6">
          <Toggle checked={d.acceptsOnlineOrders} onChange={(v) => set("acceptsOnlineOrders", v)} label="Taking online orders" />
          <Toggle checked={d.deliveryEnabled} onChange={(v) => set("deliveryEnabled", v)} label="Delivery" />
          <Toggle checked={d.pickupEnabled} onChange={(v) => set("pickupEnabled", v)} label="Pickup" />
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          <Field id="st-radius" label="Delivery radius (km)" inputMode="decimal" value={d.deliveryRadiusKm} onChange={(e) => set("deliveryRadiusKm", e.target.value)} error={errors.deliveryRadiusKm} />
          <Field id="st-min" label="Minimum order (₹)" inputMode="decimal" value={d.minOrderValue} onChange={(e) => set("minOrderValue", e.target.value)} error={errors.minOrderValue} />
          <Field id="st-free" label="Free delivery above (₹)" inputMode="decimal" value={d.freeDeliveryAbove} onChange={(e) => set("freeDeliveryAbove", e.target.value)} error={errors.freeDeliveryAbove} hint="Empty means never free." />
          <Field id="st-lead" label="Pickup ready in (min)" type="number" min={0} value={d.pickupLeadMinutes} onChange={(e) => set("pickupLeadMinutes", e.target.value)} error={errors.pickupLeadMinutes} />
        </div>
        <div className="grid items-end gap-3 md:grid-cols-4">
          <Field id="st-lat" label="Store latitude" inputMode="decimal" value={d.latitude} onChange={(e) => set("latitude", e.target.value)} error={errors.latitude} />
          <Field id="st-lng" label="Store longitude" inputMode="decimal" value={d.longitude} onChange={(e) => set("longitude", e.target.value)} error={errors.longitude} />
          <button type="button" className="btn-outline" onClick={pinFromDevice}>
            Use this device's location
          </button>
          <p className="text-xs text-stone-500">Delivery distance is measured from here.</p>
        </div>
        <FormError message={errors._} />
        {canEdit ? (
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={m.isPending}>
              {m.isPending ? "Saving…" : "Save"}
            </button>
            <Saved show={ok} />
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

function Hours({ s, canEdit }: { s: StoreSettings; canEdit: boolean }) {
  const saved = useStoreSaved();
  const [days, setDays] = useState(() =>
    DAYS.map((_, i) => {
      const h = s.hours.find((x) => x.dayOfWeek === i);
      return { dayOfWeek: i, opensAt: h?.opensAt.slice(0, 5) ?? "09:00", closesAt: h?.closesAt.slice(0, 5) ?? "21:00", isClosed: h ? h.isClosed : true };
    }),
  );
  const [ok, setOk] = useState(false);
  const m = useMutation({
    mutationFn: () => admin.store.setHours(days),
    onSuccess: (s) => {
      saved(s);
      setOk(true);
    },
  });
  const set = (i: number, patch: Partial<(typeof days)[number]>) => {
    setOk(false);
    setDays(days.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  };
  return (
    <section className="card p-5">
      <h2 className="mb-3 font-semibold">Opening hours</h2>
      <fieldset disabled={!canEdit}>
        <table className="w-full text-sm">
          <tbody>
            {days.map((d, i) => (
              <tr key={i} className="border-t border-stone-100 first:border-0">
                <td className="py-2 pr-3 font-medium">{DAYS[i]}</td>
                <td className="py-2 pr-3">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={!d.isClosed} onChange={(e) => set(i, { isClosed: !e.target.checked })} /> Open
                  </label>
                </td>
                <td className="py-2">
                  {d.isClosed ? (
                    <span className="text-stone-500">Closed</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <input type="time" className="input w-auto" aria-label={`${DAYS[i]} opens`} value={d.opensAt} onChange={(e) => set(i, { opensAt: e.target.value })} />
                      to
                      <input type="time" className="input w-auto" aria-label={`${DAYS[i]} closes`} value={d.closesAt} onChange={(e) => set(i, { closesAt: e.target.value })} />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ErrorText error={m.error} />
        {canEdit ? (
          <div className="mt-3 flex items-center gap-3">
            <button type="button" className="btn-primary" onClick={() => m.mutate()} disabled={m.isPending}>
              Save hours
            </button>
            <Saved show={ok} />
          </div>
        ) : null}
      </fieldset>
    </section>
  );
}

function Rules({ s, canEdit }: { s: StoreSettings; canEdit: boolean }) {
  const saved = useStoreSaved();
  const [d, setD] = useState({ maxDistanceKm: "", charge: "", minOrderValue: "0" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const add = useMutation({
    mutationFn: async () => {
      const r = validate(deliveryRuleSchema, { maxDistanceKm: Number(d.maxDistanceKm), charge: d.charge.trim(), minOrderValue: d.minOrderValue.trim() || "0" });
      if (!r.ok) throw r.errors;
      return admin.store.addRule(r.data);
    },
    onSuccess: (s) => {
      saved(s);
      setD({ maxDistanceKm: "", charge: "", minOrderValue: "0" });
      setErrors({});
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const remove = useMutation({ mutationFn: (id: string) => admin.store.removeRule(id), onSuccess: saved });
  const rules = [...s.deliveryRules].sort((a, b) => Number(a.maxDistanceKm) - Number(b.maxDistanceKm));
  return (
    <section className="card p-5">
      <h2 className="mb-1 font-semibold">Delivery charges</h2>
      <p className="mb-3 text-xs text-stone-500">The first band that covers the distance applies. Orders above the free-delivery amount pay nothing.</p>
      <ul className="mb-3 text-sm">
        {rules.length === 0 ? <li className="text-stone-500">No charges set: delivery is free.</li> : null}
        {rules.map((r) => (
          <li key={r.id} className="flex items-center justify-between border-t border-stone-100 py-2 first:border-0">
            <span>
              Up to {Number(r.maxDistanceKm)} km: <span className="font-medium">{formatINR(r.charge)}</span>
              {Number(r.minOrderValue) > 0 ? <span className="text-stone-500"> (orders over {formatINR(r.minOrderValue)})</span> : null}
            </span>
            {canEdit ? (
              <button type="button" className="btn-ghost text-red-700" onClick={() => remove.mutate(r.id)}>
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <form
          className="grid items-end gap-2 sm:grid-cols-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field id="r-km" label="Up to (km)" inputMode="decimal" value={d.maxDistanceKm} onChange={(e) => setD({ ...d, maxDistanceKm: e.target.value })} error={errors.maxDistanceKm} />
          <Field id="r-charge" label="Charge (₹)" inputMode="decimal" value={d.charge} onChange={(e) => setD({ ...d, charge: e.target.value })} error={errors.charge} />
          <Field id="r-min" label="Min order (₹)" inputMode="decimal" value={d.minOrderValue} onChange={(e) => setD({ ...d, minOrderValue: e.target.value })} error={errors.minOrderValue} />
          <button type="submit" className="btn-outline" disabled={add.isPending}>
            Add band
          </button>
        </form>
      ) : null}
      <FormError message={errors._} />
      <ErrorText error={remove.error} />
    </section>
  );
}

function Slots({ s, canEdit }: { s: StoreSettings; canEdit: boolean }) {
  const saved = useStoreSaved();
  const [d, setD] = useState({ label: "", startsAt: "", endsAt: "", maxOrders: "", extraCharge: "0" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const add = useMutation({
    mutationFn: async () => {
      const r = validate(deliverySlotSchema, { label: d.label, startsAt: d.startsAt, endsAt: d.endsAt, maxOrders: d.maxOrders ? Number(d.maxOrders) : null, extraCharge: d.extraCharge.trim() || "0" });
      if (!r.ok) throw r.errors;
      return admin.store.addSlot(r.data);
    },
    onSuccess: (s) => {
      saved(s);
      setD({ label: "", startsAt: "", endsAt: "", maxOrders: "", extraCharge: "0" });
      setErrors({});
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const update = useMutation({ mutationFn: ({ id, body }: { id: string; body: { isActive?: boolean; maxOrders?: number | null } }) => admin.store.updateSlot(id, body), onSuccess: saved });
  return (
    <section className="card p-5">
      <h2 className="mb-1 font-semibold">Delivery and pickup slots</h2>
      <p className="mb-3 text-xs text-stone-500">Customers pick one of these at checkout. A limit stops new orders once the slot is full.</p>
      <ul className="mb-3 text-sm">
        {s.slots.length === 0 ? <li className="text-stone-500">No slots: customers order for as soon as possible.</li> : null}
        {s.slots.map((sl) => (
          <li key={sl.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 py-2 first:border-0">
            <span>
              <span className="font-medium">{sl.label}</span> {sl.startsAt.slice(0, 5)}–{sl.endsAt.slice(0, 5)}
              {Number(sl.extraCharge) > 0 ? ` · +${formatINR(sl.extraCharge)}` : ""}
              {sl.maxOrders ? <span className="text-stone-500"> · up to {sl.maxOrders} orders</span> : null}
            </span>
            <Toggle checked={sl.isActive} disabled={!canEdit || update.isPending} label={sl.isActive ? "On" : "Off"} onChange={(isActive) => update.mutate({ id: sl.id, body: { isActive } })} />
          </li>
        ))}
      </ul>
      {canEdit ? (
        <form
          className="grid items-end gap-2 sm:grid-cols-3 lg:grid-cols-6"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field id="sl-label" label="Name" placeholder="Evening" value={d.label} onChange={(e) => setD({ ...d, label: e.target.value })} error={errors.label} />
          <Field id="sl-start" label="From" type="time" value={d.startsAt} onChange={(e) => setD({ ...d, startsAt: e.target.value })} error={errors.startsAt} />
          <Field id="sl-end" label="To" type="time" value={d.endsAt} onChange={(e) => setD({ ...d, endsAt: e.target.value })} error={errors.endsAt} />
          <Field id="sl-max" label="Order limit" type="number" min={1} value={d.maxOrders} onChange={(e) => setD({ ...d, maxOrders: e.target.value })} error={errors.maxOrders} />
          <Field id="sl-extra" label="Extra (₹)" inputMode="decimal" value={d.extraCharge} onChange={(e) => setD({ ...d, extraCharge: e.target.value })} error={errors.extraCharge} />
          <button type="submit" className="btn-outline" disabled={add.isPending}>
            Add slot
          </button>
        </form>
      ) : null}
      <FormError message={errors._} />
      <ErrorText error={update.error} />
    </section>
  );
}

function Holidays({ branchId, canEdit }: { branchId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const key = ["admin-holidays", branchId];
  const list = useQuery({ queryKey: key, queryFn: () => admin.settings.holidays(branchId) });
  const [d, setD] = useState({ date: "", reason: "", acceptPreorders: false });
  const [errors, setErrors] = useState<FieldErrors>({});
  const add = useMutation({
    mutationFn: async () => {
      const r = validate(holidaySchema, { date: d.date, reason: d.reason.trim() || undefined, acceptPreorders: d.acceptPreorders });
      if (!r.ok) throw r.errors;
      return admin.settings.addHoliday(branchId, r.data);
    },
    onSuccess: (rows) => {
      qc.setQueryData(key, rows);
      setD({ date: "", reason: "", acceptPreorders: false });
      setErrors({});
    },
    onError: (e) => setErrors(e instanceof Error || typeof e !== "object" ? apiErrors(e) : (e as FieldErrors)),
  });
  const remove = useMutation({ mutationFn: (id: string) => admin.settings.removeHoliday(branchId, id), onSuccess: (rows) => qc.setQueryData(key, rows) });
  return (
    <section className="card p-5">
      <h2 className="mb-1 font-semibold">Holidays</h2>
      <p className="mb-3 text-xs text-stone-500">The store takes no orders for these days.</p>
      <ErrorText error={list.error ?? remove.error} />
      <ul className="mb-3 text-sm">
        {list.data?.length === 0 ? <li className="text-stone-500">No holidays coming up.</li> : null}
        {list.data?.map((h) => (
          <li key={h.id} className="flex items-center justify-between border-t border-stone-100 py-2 first:border-0">
            <span>
              <span className="font-medium">{formatDay(h.date)}</span> {h.reason ? `· ${h.reason}` : ""} {h.acceptPreorders ? <Pill>Pre-orders allowed</Pill> : null}
            </span>
            {canEdit ? (
              <button type="button" className="btn-ghost text-red-700" onClick={() => remove.mutate(h.id)}>
                Remove
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <form
          className="grid items-end gap-2 sm:grid-cols-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field id="h-date" label="Date" type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} error={errors.date} />
          <Field id="h-reason" label="Reason" placeholder="Diwali" value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} error={errors.reason} />
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-600" checked={d.acceptPreorders} onChange={(e) => setD({ ...d, acceptPreorders: e.target.checked })} /> Allow pre-orders
          </label>
          <button type="submit" className="btn-outline" disabled={add.isPending}>
            Add holiday
          </button>
        </form>
      ) : null}
      <FormError message={errors._} />
    </section>
  );
}

export default function StorePage() {
  const { can } = useAuth();
  const allowed = can(PERMISSIONS.SETTINGS_VIEW);
  const q = useQuery({ queryKey: KEY, queryFn: admin.store.get, enabled: allowed });
  if (!allowed) return <NoAccess />;
  const canEdit = can(PERMISSIONS.SETTINGS_MANAGE);
  return (
    <>
      <PageHeader title="Store & delivery" sub="How and when customers can order online." />
      <ErrorText error={q.error} />
      {q.isPending ? (
        <Skeleton h="h-96" />
      ) : q.data ? (
        <div className="space-y-4">
          <DeliverySettings key={q.data.branchId} s={q.data} canEdit={canEdit} />
          <div className="grid gap-4 xl:grid-cols-2">
            <Hours s={q.data} canEdit={canEdit} />
            <div className="space-y-4">
              <Rules s={q.data} canEdit={canEdit} />
              <Holidays branchId={q.data.branchId} canEdit={canEdit} />
            </div>
          </div>
          <Slots s={q.data} canEdit={canEdit} />
        </div>
      ) : null}
    </>
  );
}
