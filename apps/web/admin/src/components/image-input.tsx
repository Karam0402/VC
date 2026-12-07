"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/api";

type Purpose = "CATEGORY_IMAGE" | "BANNER" | "CAKE_OPTION" | "PRODUCT_IMAGE";
const TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Uploads straight to Cloudinary with a signed ticket from the API; returns the https URL. */
export function ImageInput({ id, label, value, onChange, purpose, error, hint }: { id: string; label: string; value: string | null; onChange: (url: string | null) => void; purpose: Purpose; error?: string; hint?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const pick = async (file: File) => {
    setProblem(null);
    if (!TYPES.includes(file.type)) return setProblem("Use a JPG, PNG or WebP image.");
    if (file.size > 5 * 1024 * 1024) return setProblem("Images must be 5 MB or smaller.");
    setBusy(true);
    try {
      const up = await api.uploads.upload(file, purpose, file.size);
      onChange(up.url);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <span className="label" id={`${id}-label`}>
        {label}
      </span>
      <div className="flex items-center gap-3">
        {value ? <img src={value} alt="" className="h-16 w-24 rounded border border-stone-200 object-cover" /> : <div className="grid h-16 w-24 place-items-center rounded border border-dashed border-stone-300 text-xs text-stone-400">No image</div>}
        <input
          ref={ref}
          id={id}
          type="file"
          accept={TYPES.join(",")}
          className="sr-only"
          aria-labelledby={`${id}-label`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void pick(f);
          }}
        />
        <button type="button" className="btn-outline" disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? "Uploading…" : value ? "Replace" : "Upload"}
        </button>
        {value ? (
          <button type="button" className="btn-ghost" onClick={() => onChange(null)}>
            Remove
          </button>
        ) : null}
      </div>
      {problem || error ? <p className="mt-1 text-sm text-red-700">{problem ?? error}</p> : hint ? <p className="mt-1 text-xs text-stone-500">{hint}</p> : null}
    </div>
  );
}
