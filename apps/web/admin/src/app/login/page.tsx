"use client";
import { emailLoginSchema } from "@erp/validation";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/components/auth";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, safeNext, validate, type FieldErrors } from "@/lib/form";

const STORE_NAME = process.env.NEXT_PUBLIC_STORE_NAME ?? "Bakery & Kitchen";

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
    <div className="grid min-h-dvh place-items-center p-4">
      <form className="card w-full max-w-sm space-y-4 p-6" onSubmit={(e) => (e.preventDefault(), submit())}>
        <div>
          <h1 className="text-xl font-bold text-choco-700">{STORE_NAME}</h1>
          <p className="text-sm text-stone-500">Staff sign-in</p>
        </div>
        <FormError message={errors._} />
        <Field id="email" label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
        <Field id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
        {status === "signedOut" ? null : <p className="text-center text-xs text-stone-400">Checking your session…</p>}
      </form>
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
