"use client";
import { emailLoginSchema, requestOtpSchema, verifyOtpSchema } from "@erp/validation";
import { formatPhone, type AuthResponse } from "@erp/api-client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth-context";
import { Field, FormError } from "@/components/field";
import { GoogleButton } from "@/components/google-button";
import { api } from "@/lib/api";
import { apiErrors, safeNext, validate, type FieldErrors } from "@/lib/form";

/** Set NEXT_PUBLIC_PHONE_LOGIN="false" while the API has no SMS provider (SMS_PROVIDER=disabled). */
const PHONE_LOGIN = process.env.NEXT_PUBLIC_PHONE_LOGIN !== "false";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { signedIn, status } = useAuth();
  const [mode, setMode] = useState<"otp" | "email">(PHONE_LOGIN ? "otp" : "email");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  // Already signed in when landing here: go on. (Not while finishing a sign-in below, which picks its own target.)
  const completing = useRef(false);
  useEffect(() => {
    if (status === "signedIn" && !completing.current) router.replace(next);
  }, [status, next, router]);

  const done = async (res: AuthResponse) => {
    completing.current = true;
    await signedIn(res);
    router.replace(res.isNewUser && !res.user?.fullName ? "/account?welcome=1" : next);
  };

  // ------------------------------------------------------------- phone + OTP
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [fullName, setFullName] = useState("");
  const [referralCode, setReferralCode] = useState(params.get("ref") ?? "");

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function sendOtp() {
    const v = validate(requestOtpSchema, { phone });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      const r = await api.auth.requestOtp(v.data);
      setSentTo(v.data.phone);
      setResendIn(r.resendIn);
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    const v = validate(verifyOtpSchema, { phone: sentTo, code, fullName: fullName || undefined, referralCode: referralCode || undefined });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      await done(await api.auth.verifyOtp(v.data));
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------- email/password
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  async function emailLogin() {
    const v = validate(emailLoginSchema, { email, password });
    if (!v.ok) return setErrors(v.errors);
    setBusy(true);
    setErrors({});
    try {
      await done(await api.auth.login(v.data));
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  async function google(idToken: string) {
    setBusy(true);
    setErrors({});
    try {
      await done(await api.auth.google({ idToken, referralCode: referralCode || undefined }));
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card space-y-6 p-6 sm:p-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-choco-700">Sign in or create an account</h1>
        <p className="mt-1 text-sm text-stone-600">Track orders, save addresses and earn reward points.</p>
      </div>
      {PHONE_LOGIN && (<div className="grid grid-cols-2 rounded-lg bg-stone-100 p-1 text-sm font-medium" role="tablist">
        {(["otp", "email"] as const).map((m) => (
          <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => (setMode(m), setErrors({}))} className={`rounded-md py-2 ${mode === m ? "bg-white shadow-sm" : "text-stone-600"}`}>
            {m === "otp" ? "Mobile number" : "Email"}
          </button>
        ))}
      </div>)}
      <FormError message={errors._} />

      {mode === "otp" ? (
        !sentTo ? (
          <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), sendOtp())}>
            <Field id="phone" label="Mobile number" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} error={errors.phone} />
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? "Sending…" : "Send OTP"}
            </button>
          </form>
        ) : (
          <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), verifyOtp())}>
            <p className="text-sm text-stone-600">
              Enter the 6-digit code sent to <strong>{formatPhone(sentTo)}</strong>.{" "}
              <button type="button" className="text-brand-700 underline" onClick={() => (setSentTo(null), setCode(""))}>
                Change
              </button>
            </p>
            <Field id="code" label="OTP" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} error={errors.code} />
            <details className="text-sm">
              <summary className="cursor-pointer text-stone-600">New here? Add your name and a referral code</summary>
              <div className="mt-3 space-y-3">
                <Field id="fullName" label="Your name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} error={errors.fullName} />
                <Field id="ref" label="Referral code (optional)" value={referralCode} onChange={(e) => setReferralCode(e.target.value.toUpperCase())} error={errors.referralCode} />
              </div>
            </details>
            <button className="btn-primary w-full" disabled={busy || code.length !== 6}>
              {busy ? "Verifying…" : "Verify and continue"}
            </button>
            <button type="button" className="btn-ghost w-full" disabled={busy || resendIn > 0} onClick={sendOtp}>
              {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
            </button>
          </form>
        )
      ) : (
        <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), emailLogin())}>
          <Field id="email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
          <Field id="password" label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password} />
          <button className="btn-primary w-full" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <div className="flex justify-between text-sm">
            <Link href="/forgot-password" className="text-brand-700 hover:underline">
              Forgot password?
            </Link>
            <Link href={`/register?next=${encodeURIComponent(next)}`} className="text-brand-700 hover:underline">
              Create an account
            </Link>
          </div>
        </form>
      )}
      <GoogleButton onToken={google} />
    </div>
  );
}
