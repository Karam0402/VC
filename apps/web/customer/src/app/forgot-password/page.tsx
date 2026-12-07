"use client";
import { forgotPasswordSchema } from "@erp/validation";
import Link from "next/link";
import { useState } from "react";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-md py-6">
      <form
        className="card space-y-4 p-6 sm:p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          const v = validate(forgotPasswordSchema, { email });
          if (!v.ok) return setErrors(v.errors);
          setBusy(true);
          try {
            await api.auth.forgotPassword(v.data.email);
            setSent(true);
          } catch (err) {
            setErrors(apiErrors(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="font-display text-2xl font-bold text-choco-700">Reset your password</h1>
        {sent ? (
          <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">
            If an account exists for {email}, we have emailed a reset link. It works for 30 minutes.
          </p>
        ) : (
          <>
            <FormError message={errors._} />
            <Field id="email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
            <button className="btn-primary w-full" disabled={busy}>
              Send reset link
            </button>
          </>
        )}
        <p className="text-center text-sm">
          Signed up with your mobile number?{" "}
          <Link href="/login" className="text-brand-700 hover:underline">
            Sign in with OTP
          </Link>
        </p>
      </form>
    </div>
  );
}
