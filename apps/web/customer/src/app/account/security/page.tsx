"use client";
import { changePasswordSchema } from "@erp/validation";
import { useState } from "react";
import { useAuth } from "@/components/auth-context";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

export default function SecurityPage() {
  const { user, reload } = useAuth();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <form
        className="card space-y-4 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg(null);
          const v = validate(changePasswordSchema, { currentPassword: user?.hasPassword ? currentPassword : undefined, newPassword });
          if (!v.ok) return setErrors(v.errors);
          try {
            await api.auth.changePassword(v.data);
            setErrors({});
            setCurrent("");
            setNew("");
            setMsg("Password updated. Other devices have been signed out.");
            await reload();
          } catch (err) {
            setErrors(apiErrors(err));
          }
        }}
      >
        <h1 className="font-display text-2xl font-bold text-choco-700">{user?.hasPassword ? "Change password" : "Set a password"}</h1>
        {!user?.hasPassword ? <p className="text-sm text-stone-600">You sign in with OTP or Google. Add a password to also sign in with your email.</p> : null}
        <FormError message={errors._} />
        {msg ? (
          <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">
            {msg}
          </p>
        ) : null}
        {user?.hasPassword ? <Field id="current" label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} error={errors.currentPassword} /> : null}
        <Field id="new" label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} error={errors.newPassword} />
        <button className="btn-primary">Save password</button>
      </form>
      <div className="card flex flex-wrap items-center justify-between gap-3 p-6">
        <div>
          <p className="font-semibold">Sign out everywhere</p>
          <p className="text-sm text-stone-600">Ends your session on every phone and browser, including this one.</p>
        </div>
        <button
          type="button"
          className="btn-outline"
          onClick={async () => {
            await api.http.request("/auth/logout-all", { method: "POST" }).catch(() => undefined);
            await api.http.clearSession();
            window.location.href = "/login";
          }}
        >
          Sign out of all devices
        </button>
      </div>
    </div>
  );
}
