"use client";
import type { Branch, BusinessSettings } from "@erp/api-client";
import { PERMISSIONS } from "@erp/shared-types";
import { branchSchema, businessSettingsSchema } from "@erp/validation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { NoAccess } from "@/components/shell";
import { ErrorText, PageHeader, Skeleton, Toggle } from "@/components/ui";
import { admin } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

const nul = (v: string) => (v.trim() ? v.trim() : null);

function Business({ s, canEdit }: { s: BusinessSettings; canEdit: boolean }) {
  const qc = useQueryClient();
  const [d, setD] = useState({
    businessName: s.businessName,
    legalName: s.legalName ?? "",
    gstin: s.gstin ?? "",
    pan: s.pan ?? "",
    fssaiLicenseNo: s.fssaiLicenseNo ?? "",
    contactPhone: s.contactPhone ?? "",
    contactEmail: s.contactEmail ?? "",
    whatsappNumber: s.whatsappNumber ?? "",
    pricesIncludeTax: s.pricesIncludeTax,
    loyaltyPointsPerRupee: s.loyaltyPointsPerRupee,
    loyaltyPointValue: s.loyaltyPointValue,
    referralBonusPoints: String(s.referralBonusPoints),
    cod: s.paymentConfig.cod,
    online: s.paymentConfig.online,
    footerNote: s.invoiceConfig.footerNote ?? "",
    termsText: s.invoiceConfig.termsText ?? "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [ok, setOk] = useState(false);
  const m = useMutation({
    mutationFn: (body: Parameters<typeof admin.settings.update>[0]) => admin.settings.update(body),
    onSuccess: (s) => {
      qc.setQueryData(["admin-settings"], s);
      setOk(true);
    },
    onError: (e) => setErrors(apiErrors(e)),
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setOk(false);
    setD({ ...d, [k]: v });
  };

  return (
    <form
      className="card p-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const r = validate(businessSettingsSchema, {
          businessName: d.businessName,
          legalName: d.legalName,
          gstin: nul(d.gstin)?.toUpperCase() ?? null,
          pan: nul(d.pan),
          fssaiLicenseNo: nul(d.fssaiLicenseNo),
          contactPhone: nul(d.contactPhone),
          contactEmail: nul(d.contactEmail),
          whatsappNumber: nul(d.whatsappNumber),
          pricesIncludeTax: d.pricesIncludeTax,
          loyaltyPointsPerRupee: d.loyaltyPointsPerRupee.trim(),
          loyaltyPointValue: d.loyaltyPointValue.trim(),
          referralBonusPoints: Number(d.referralBonusPoints),
          paymentConfig: { cod: d.cod, online: d.online },
          invoiceConfig: { footerNote: d.footerNote, termsText: d.termsText },
        });
        if (!r.ok) return setErrors(r.errors);
        setErrors({});
        m.mutate(r.data as Parameters<typeof admin.settings.update>[0]);
      }}
    >
      <fieldset disabled={!canEdit} className="space-y-5">
        <div>
          <h2 className="mb-3 font-semibold">Business</h2>
          <div className="grid gap-3 md:grid-cols-2">
            <Field id="bs-name" label="Shop name" required value={d.businessName} onChange={(e) => set("businessName", e.target.value)} error={errors.businessName} hint="Shown on the website, app and bills." />
            <Field id="bs-legal" label="Legal name" value={d.legalName} onChange={(e) => set("legalName", e.target.value)} error={errors.legalName} hint="As on the GST certificate." />
            <Field id="bs-gstin" label="GSTIN" value={d.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} error={errors.gstin} maxLength={15} />
            <Field id="bs-pan" label="PAN" value={d.pan} onChange={(e) => set("pan", e.target.value.toUpperCase())} error={errors.pan} maxLength={10} />
            <Field id="bs-fssai" label="FSSAI licence number" inputMode="numeric" value={d.fssaiLicenseNo} onChange={(e) => set("fssaiLicenseNo", e.target.value)} error={errors.fssaiLicenseNo} maxLength={14} />
          </div>
        </div>
        <div>
          <h2 className="mb-3 font-semibold">Contact</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <Field id="bs-phone" label="Phone" inputMode="tel" value={d.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} error={errors.contactPhone} />
            <Field id="bs-email" label="Email" type="email" value={d.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} error={errors.contactEmail} />
            <Field id="bs-wa" label="WhatsApp" inputMode="tel" value={d.whatsappNumber} onChange={(e) => set("whatsappNumber", e.target.value)} error={errors.whatsappNumber} />
          </div>
        </div>
        <div>
          <h2 className="mb-3 font-semibold">Prices and payments</h2>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={d.pricesIncludeTax} onChange={(v) => set("pricesIncludeTax", v)} label="Menu prices include GST" />
            <Toggle checked={d.online} onChange={(v) => set("online", v)} label="Online payment (Razorpay)" />
            <Toggle checked={d.cod} onChange={(v) => set("cod", v)} label="Cash on delivery" />
          </div>
          {errors.paymentConfig ? <p className="mt-1 text-sm text-red-700">{errors.paymentConfig}</p> : null}
        </div>
        <div>
          <h2 className="mb-1 font-semibold">Loyalty</h2>
          <p className="mb-3 text-xs text-stone-500">
            With these values, a ₹1,000 order earns {Math.floor(1000 * Number(d.loyaltyPointsPerRupee || 0))} points, worth ₹{(Math.floor(1000 * Number(d.loyaltyPointsPerRupee || 0)) * Number(d.loyaltyPointValue || 0)).toFixed(2)}.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            <Field id="bs-ppr" label="Points per ₹1 spent" inputMode="decimal" value={d.loyaltyPointsPerRupee} onChange={(e) => set("loyaltyPointsPerRupee", e.target.value)} error={errors.loyaltyPointsPerRupee} />
            <Field id="bs-pv" label="Value of 1 point (₹)" inputMode="decimal" value={d.loyaltyPointValue} onChange={(e) => set("loyaltyPointValue", e.target.value)} error={errors.loyaltyPointValue} />
            <Field id="bs-ref" label="Referral bonus (points)" type="number" min={0} value={d.referralBonusPoints} onChange={(e) => set("referralBonusPoints", e.target.value)} error={errors.referralBonusPoints} />
          </div>
        </div>
        <div>
          <h2 className="mb-3 font-semibold">Invoice</h2>
          <div className="grid gap-3 md:grid-cols-2">
            <Field id="bs-foot" label="Footer note" value={d.footerNote} onChange={(e) => set("footerNote", e.target.value)} error={errors["invoiceConfig.footerNote"]} maxLength={300} />
            <Field id="bs-terms" label="Terms" error={errors["invoiceConfig.termsText"]}>
              <textarea id="bs-terms" className="input" rows={2} maxLength={1000} value={d.termsText} onChange={(e) => set("termsText", e.target.value)} />
            </Field>
          </div>
        </div>
        <FormError message={errors._} />
        {canEdit ? (
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={m.isPending}>
              {m.isPending ? "Saving…" : "Save business details"}
            </button>
            {ok ? <span role="status" className="text-sm text-green-800">Saved</span> : null}
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

function BranchForm({ b, states, canEdit }: { b: Branch; states: string[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ name: b.name, addressLine1: b.addressLine1, addressLine2: b.addressLine2 ?? "", city: b.city, state: states.includes(b.state) ? b.state : "", pincode: b.pincode, phone: b.phone ?? "", gstin: b.gstin ?? "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [ok, setOk] = useState(false);
  const m = useMutation({
    mutationFn: (body: Parameters<typeof admin.settings.updateBranch>[1]) => admin.settings.updateBranch(b.id, body),
    onSuccess: () => {
      setOk(true);
      return qc.invalidateQueries({ queryKey: ["admin-branches"] });
    },
    onError: (e) => setErrors(apiErrors(e)),
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setOk(false);
    setD({ ...d, [k]: v });
  };
  return (
    <form
      className="card p-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const r = validate(branchSchema, { ...d, addressLine2: d.addressLine2, phone: nul(d.phone), gstin: nul(d.gstin)?.toUpperCase() ?? null });
        if (!r.ok) return setErrors(r.errors);
        setErrors({});
        m.mutate(r.data as Parameters<typeof admin.settings.updateBranch>[1]);
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">
          {b.name} <span className="text-xs font-normal text-stone-500">({b.code})</span>
        </h2>
      </div>
      {b.needsSetup ? (
        <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Set the real address and state. GST on online orders is worked out from the state, so until then every order is billed as inter-state (IGST).
        </p>
      ) : null}
      <fieldset disabled={!canEdit} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <Field id={`br-name-${b.id}`} label="Branch name" value={d.name} onChange={(e) => set("name", e.target.value)} error={errors.name} />
          <Field id={`br-phone-${b.id}`} label="Phone" inputMode="tel" value={d.phone} onChange={(e) => set("phone", e.target.value)} error={errors.phone} />
          <Field id={`br-a1-${b.id}`} label="Address line 1" value={d.addressLine1} onChange={(e) => set("addressLine1", e.target.value)} error={errors.addressLine1} />
          <Field id={`br-a2-${b.id}`} label="Address line 2" value={d.addressLine2} onChange={(e) => set("addressLine2", e.target.value)} error={errors.addressLine2} />
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          <Field id={`br-city-${b.id}`} label="City" value={d.city} onChange={(e) => set("city", e.target.value)} error={errors.city} />
          <Field id={`br-state-${b.id}`} label="State" error={errors.state}>
            <select id={`br-state-${b.id}`} className="input" value={d.state} onChange={(e) => set("state", e.target.value)}>
              <option value="">Choose state</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
          <Field id={`br-pin-${b.id}`} label="PIN code" inputMode="numeric" maxLength={6} value={d.pincode} onChange={(e) => set("pincode", e.target.value)} error={errors.pincode} />
          <Field id={`br-gstin-${b.id}`} label="Branch GSTIN" maxLength={15} value={d.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} error={errors.gstin} hint="First two digits must match the state." />
        </div>
        <FormError message={errors._} />
        {canEdit ? (
          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={m.isPending}>
              {m.isPending ? "Saving…" : "Save branch"}
            </button>
            {ok ? <span role="status" className="text-sm text-green-800">Saved</span> : null}
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

export default function SettingsPage() {
  const { can } = useAuth();
  const allowed = can(PERMISSIONS.SETTINGS_VIEW);
  const settings = useQuery({ queryKey: ["admin-settings"], queryFn: admin.settings.get, enabled: allowed });
  const branches = useQuery({ queryKey: ["admin-branches"], queryFn: admin.settings.branches, enabled: allowed });
  if (!allowed) return <NoAccess />;
  const canEdit = can(PERMISSIONS.SETTINGS_MANAGE);
  return (
    <>
      <PageHeader title="Business details" sub="Used on invoices, the website footer and GST calculation." />
      <ErrorText error={settings.error ?? branches.error} />
      {settings.isPending || branches.isPending ? (
        <Skeleton h="h-96" />
      ) : (
        <div className="space-y-4">
          {branches.data?.data.map((b) => <BranchForm key={`${b.id}-${b.state}`} b={b} states={branches.data.meta.states} canEdit={canEdit} />)}
          {settings.data ? <Business s={settings.data} canEdit={canEdit} /> : null}
        </div>
      )}
    </>
  );
}
