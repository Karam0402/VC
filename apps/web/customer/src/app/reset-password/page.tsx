"use client";
import { resetPasswordSchema } from "@erp/validation";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [newPassword, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  if (done) {
    return (
      <div className="card space-y-3 p-6 text-center">
        <p className="font-semibold">Password updated.</p>
        <Link href="/login" className="btn-primary">
          Sign in
        </Link>
      </div>
    );
  }
  return (
    <form
      className="card space-y-4 p-6 sm:p-8"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = validate(resetPasswordSchema, { token, newPassword });
        if (!v.ok) return setErrors(v.errors.token ? { _: "This reset link is invalid. Please request a new one." } : v.errors);
        try {
          await api.auth.resetPassword(v.data);
          setDone(true);
        } catch (err) {
          setErrors(apiErrors(err));
        }
      }}
    >
      <h1 className="font-display text-2xl font-bold text-choco-700">Choose a new password</h1>
      <FormError message={errors._} />
      <Field id="newPassword" label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setPassword(e.target.value)} error={errors.newPassword} />
      <button className="btn-primary w-full">Update password</button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto max-w-md py-6">
      <Suspense>
        <ResetForm />
      </Suspense>
    </div>
  );
}
