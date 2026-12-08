"use client";
import { emailLoginSchema } from "@erp/validation";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, safeNext, validate, type FieldErrors } from "@/lib/form";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Velvet Crust";

function LoginForm() {
  const { status, reload } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"), "/");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === "signedIn") router.replace(next === "/login" ? "/" : next);
  }, [status, next, router]);

  async function submit() {
    const v = validate(emailLoginSchema, { email, password });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      await api.auth.login(v.data);
      if (!(await reload())) setErrors({ _: "This account doesn't have access to the back office." });
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh bg-white lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-ink-900 p-12 text-white lg:flex lg:flex-col">
        <div aria-hidden className="absolute -top-40 -right-40 size-[520px] rounded-full bg-brand-500/25 blur-3xl" />
        <div aria-hidden className="absolute -bottom-48 -left-24 size-[420px] rounded-full bg-brand-300/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="size-12 rounded-full" />
          <span>
            <span className="block text-lg font-semibold">{STORE_NAME}</span>
            <span className="block text-xs text-white/60">Homemade Bakery</span>
          </span>
        </div>
        <div className="relative mt-auto max-w-md">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">Run the whole bakery from one place.</h2>
          <p className="mt-4 text-white/70">Orders, counter sales, kitchen, stock, purchasing, staff and reports, all in a single back office.</p>
          <ul className="mt-8 grid grid-cols-2 gap-3 text-sm text-white/85">
            {["Point of sale", "Kitchen display", "Stock & purchasing", "Sales reports"].map((t) => (
              <li key={t} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
                <span aria-hidden className="size-1.5 rounded-full bg-brand-400" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-12 text-xs text-white/55">Staff access only. Activity is logged.</p>
      </section>
      <div className="grid place-items-center p-6 sm:p-12">
        <form className="w-full max-w-sm space-y-5" onSubmit={(e) => (e.preventDefault(), submit())}>
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt={STORE_NAME} className="mb-6 size-28 rounded-full shadow-[0_8px_24px_-8px_rgb(78_44_24/0.35)]" />
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Sign in to {STORE_NAME}</h1>
            <p className="mt-1.5 text-sm text-stone-500">Staff sign-in. Use the email and password your manager gave you.</p>
          </div>
          <FormError message={errors._} />
          <Field id="email" label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
          <Field id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
          <button className="btn-primary h-10 w-full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          {status === "signedOut" ? null : <p className="text-center text-xs text-stone-500">Checking your session…</p>}
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
