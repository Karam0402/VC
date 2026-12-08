"use client";
import { addressSchema } from "@erp/validation";
import { formatPhone, type Address } from "@erp/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

const STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir",
  "Ladakh", "Lakshadweep", "Puducherry",
];

type FormState = { label: Address["label"]; recipientName: string; phone: string; addressLine1: string; addressLine2: string; landmark: string; city: string; state: string; pincode: string; isDefault: boolean; latitude?: number; longitude?: number };
const empty: FormState = { label: "HOME", recipientName: "", phone: "", addressLine1: "", addressLine2: "", landmark: "", city: "", state: "", pincode: "", isDefault: false };

/** Pin the address to the device's GPS position so delivery distance and charges are exact. */
function LocationButton({ value, onChange }: { value: { latitude?: number; longitude?: number }; onChange: (v: { latitude: number; longitude: number }) => void }) {
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const pinned = value.latitude !== undefined && value.longitude !== undefined;
  function locate() {
    if (!("geolocation" in navigator)) return (setState("error"), setMessage("Your browser can't share location."));
    setState("busy");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange({ latitude: Number(pos.coords.latitude.toFixed(6)), longitude: Number(pos.coords.longitude.toFixed(6)) });
        setState("idle");
        setMessage(null);
      },
      (err) => {
        setState("error");
        setMessage(err.code === err.PERMISSION_DENIED ? "Location permission was denied. You can still save the address." : "Couldn't get your location. Try again outdoors or save without it.");
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <button type="button" className="btn-outline" onClick={locate} disabled={state === "busy"} data-testid="use-location">
        {state === "busy" ? "Finding you…" : pinned ? "Update location pin" : "Use my current location"}
      </button>
      {pinned ? <span className="text-veg" data-testid="location-pinned">Location pinned ✓</span> : <span className="text-stone-500">Helps us work out the exact delivery charge</span>}
      {message ? <span className="w-full text-red-700" role="alert">{message}</span> : null}
    </div>
  );
}

function AddressForm({ initial, onDone, onCancel }: { initial?: Address; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState<FormState>(
    initial
      ? {
          label: initial.label,
          recipientName: initial.recipientName,
          phone: initial.phone.replace(/^\+91/, ""),
          addressLine1: initial.addressLine1,
          addressLine2: initial.addressLine2 ?? "",
          landmark: initial.landmark ?? "",
          city: initial.city,
          state: initial.state,
          pincode: initial.pincode,
          isDefault: initial.isDefault,
          latitude: initial.latitude ? Number(initial.latitude) : undefined,
          longitude: initial.longitude ? Number(initial.longitude) : undefined,
        }
      : empty,
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    const body = { ...f, addressLine2: f.addressLine2 || undefined, landmark: f.landmark || undefined };
    const v = validate(addressSchema, body);
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      if (initial) await api.me.updateAddress(initial.id, v.data);
      else await api.me.addAddress(v.data);
      onDone();
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card space-y-4 p-5" onSubmit={(e) => (e.preventDefault(), submit())} aria-label={initial ? "Edit address" : "New address"}>
      <FormError message={errors._} />
      <fieldset className="flex gap-2">
        <legend className="label">Save as</legend>
        {(["HOME", "WORK", "OTHER"] as const).map((l) => (
          <label key={l} className={`chip cursor-pointer ${f.label === l ? "border-brand-500 bg-brand-50 text-brand-700" : "border-stone-300"}`}>
            <input type="radio" className="sr-only" name="label" checked={f.label === l} onChange={() => setF({ ...f, label: l })} />
            {l[0] + l.slice(1).toLowerCase()}
          </label>
        ))}
      </fieldset>
      <LocationButton value={f} onChange={(pos) => setF({ ...f, ...pos })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="recipientName" label="Recipient name" value={f.recipientName} onChange={set("recipientName")} error={errors.recipientName} autoComplete="name" />
        <Field id="aphone" label="Mobile number" type="tel" value={f.phone} onChange={set("phone")} error={errors.phone} autoComplete="tel-national" />
        <div className="sm:col-span-2">
          <Field id="addressLine1" label="Flat, house no., building, street" value={f.addressLine1} onChange={set("addressLine1")} error={errors.addressLine1} autoComplete="address-line1" />
        </div>
        <Field id="addressLine2" label="Area, locality (optional)" value={f.addressLine2} onChange={set("addressLine2")} autoComplete="address-line2" />
        <Field id="landmark" label="Landmark (optional)" value={f.landmark} onChange={set("landmark")} />
        <Field id="city" label="City" value={f.city} onChange={set("city")} error={errors.city} autoComplete="address-level2" />
        <Field id="pincode" label="PIN code" inputMode="numeric" maxLength={6} value={f.pincode} onChange={set("pincode")} error={errors.pincode} autoComplete="postal-code" />
        <Field id="state" label="State" error={errors.state}>
          <select id="state" className="input" value={f.state} onChange={set("state")} autoComplete="address-level1">
            <option value="">Select state</option>
            {STATES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-brand-500" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />
        Make this my default address
      </label>
      <div className="flex gap-3">
        <button className="btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save address"}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function AddressesPage() {
  return (
    <Suspense>
      <Addresses />
    </Suspense>
  );
}

function Addresses() {
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const { data, isLoading } = useQuery({ queryKey: ["me", "addresses"], queryFn: api.me.addresses });
  const [editing, setEditing] = useState<Address | "new" | null>(params.get("new") ? "new" : null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["me", "addresses"] });
  const makeDefault = useMutation({ mutationFn: api.me.setDefaultAddress, onSuccess: refresh });
  const remove = useMutation({ mutationFn: api.me.deleteAddress, onSuccess: refresh });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold text-choco-700">Saved addresses</h1>
        {editing === null ? (
          <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
            Add address
          </button>
        ) : null}
      </div>
      {editing !== null ? <AddressForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? undefined : editing} onCancel={() => setEditing(null)} onDone={() => {
            setEditing(null);
            void refresh();
            // Came here from checkout: go straight back.
            if (next === "/checkout") router.push(next);
          }} /> : null}
      {isLoading ? <div className="h-32 animate-pulse rounded-2xl bg-stone-100" /> : null}
      {data && !data.length && editing === null ? <p className="rounded-xl bg-cream-100 p-6 text-center text-stone-600">No saved addresses yet.</p> : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {data?.map((a) => (
          <li key={a.id} className="card space-y-2 p-4" data-testid="address">
            <p className="flex items-center gap-2 text-sm font-semibold">
              {a.label[0] + a.label.slice(1).toLowerCase()}
              {a.isDefault ? <span className="rounded-full bg-veg/10 px-2 py-0.5 text-xs text-veg">Default</span> : null}
            </p>
            <p className="text-sm text-stone-700">
              {a.recipientName}, {formatPhone(a.phone)}
              <br />
              {[a.addressLine1, a.addressLine2, a.landmark].filter(Boolean).join(", ")}
              <br />
              {a.city}, {a.state} {a.pincode}
            </p>
            <div className="flex gap-3 text-sm">
              <button type="button" className="text-brand-700 hover:underline" onClick={() => setEditing(a)}>
                Edit
              </button>
              {!a.isDefault ? (
                <button type="button" className="text-brand-700 hover:underline" onClick={() => makeDefault.mutate(a.id)}>
                  Set as default
                </button>
              ) : null}
              <button type="button" className="text-red-700 hover:underline" onClick={() => remove.mutate(a.id)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
