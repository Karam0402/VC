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
      {user?.type === "CUSTOMER" ? <DeleteAccount /> : null}
    </div>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card space-y-3 border-red-200 p-6" aria-labelledby="delete-title">
      <h2 id="delete-title" className="font-semibold text-red-800">
        Delete my account
      </h2>
      <p className="text-sm text-stone-600">
        Your name, phone, email, addresses, wishlist and reward points are erased and you are signed out everywhere. Past orders and invoices are kept without your contact details, because GST law requires it. This can&apos;t be undone.
      </p>
      {!open ? (
        <button type="button" className="btn-outline border-red-300 text-red-700" onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      ) : (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await api.me.deleteAccount();
              await api.http.clearSession();
              window.location.href = "/?deleted=1";
            } catch {
              setError("Couldn't delete the account just now. Please try again.");
              setBusy(false);
            }
          }}
        >
          <Field id="confirm-delete" label="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          {error ? <FormError message={error} /> : null}
          <div className="flex gap-2">
            <button className="btn-danger" disabled={typed !== "DELETE" || busy}>
              {busy ? "Deleting…" : "Delete my account"}
            </button>
            <button type="button" className="btn-ghost" onClick={() => (setOpen(false), setTyped(""))}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
