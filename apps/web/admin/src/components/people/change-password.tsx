"use client";
import { changePasswordSchema } from "@erp/validation";
import { useState } from "react";
import { Field, FormError } from "@/components/field";
import { api } from "@/lib/api";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

/** Staff change their own password (for example the first password the owner gave them). */
export function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!open)
    return (
      <div className="flex items-center gap-3">
        <button type="button" className="btn-ghost text-sm" onClick={() => (setOpen(true), setDone(false))}>
          Change my password
        </button>
        {done ? (
          <span className="text-sm text-green-700" role="status">
            Password changed. Other devices were signed out.
          </span>
        ) : null}
      </div>
    );
  return (
    <form
      className="card max-w-md space-y-3 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = validate(changePasswordSchema, { currentPassword, newPassword });
        if (!v.ok) return setErrors(v.errors);
        setBusy(true);
        try {
          await api.auth.changePassword(v.data);
          setErrors({});
          setCurrent("");
          setNew("");
          setOpen(false);
          setDone(true);
        } catch (err) {
          setErrors(apiErrors(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="font-semibold">Change my password</h2>
      <FormError message={errors._} />
      <Field id="current-password" label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} error={errors.currentPassword} />
      <Field id="new-password" label="New password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} error={errors.newPassword} hint="At least 8 characters with upper and lower case letters and a number." />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
