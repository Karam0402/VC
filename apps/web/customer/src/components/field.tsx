import type { InputHTMLAttributes, ReactNode } from "react";

export function Field({ label, error, hint, id, children, ...input }: { label: string; error?: string; hint?: ReactNode; id: string; children?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children ?? <input id={id} className={`input ${error ? "border-red-500" : ""}`} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...input} />}
      {error ? (
        <p id={`${id}-err`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-stone-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
      {message}
    </p>
  );
}
