"use client";
import { registerSchema } from "@erp/validation";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useAuth } from "@/components/auth-context";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, safeNext, validate, type FieldErrors } from "@/lib/form";

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { signedIn } = useAuth();
  const [form, setForm] = useState({ fullName: "", email: "", phone: "", password: "", referralCode: params.get("ref") ?? "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function submit() {
    const v = validate(registerSchema, { ...form, referralCode: form.referralCode || undefined });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      await signedIn(await api.auth.register(v.data));
      router.replace(safeNext(params.get("next")));
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card space-y-4 p-6 sm:p-8" onSubmit={(e) => (e.preventDefault(), submit())}>
      <h1 className="font-display text-2xl font-bold text-choco-700">Create your account</h1>
      <FormError message={errors._} />
      <Field id="fullName" label="Full name" autoComplete="name" value={form.fullName} onChange={set("fullName")} error={errors.fullName} />
      <Field id="email" label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email} />
      <Field id="phone" label="Mobile number" type="tel" autoComplete="tel-national" value={form.phone} onChange={set("phone")} error={errors.phone} />
      <Field id="password" label="Password" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} error={errors.password} hint="At least 8 characters, with a letter and a number." />
      <Field id="referralCode" label="Referral code (optional)" value={form.referralCode} onChange={set("referralCode")} error={errors.referralCode} />
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? "Creating account…" : "Create account"}
      </button>
      <p className="text-center text-sm text-stone-600">
        Already have an account?{" "}
        <Link href="/login" className="text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export default function RegisterPage() {
  return (
    <div className="mx-auto max-w-md py-6">
      <Suspense>
        <RegisterForm />
      </Suspense>
    </div>
  );
}
