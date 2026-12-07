"use client";
import { useState } from "react";

export function Gallery({ images, name, fallback }: { images: Array<{ id: string; url: string; altText: string | null }>; name: string; fallback: string }) {
  const [i, setI] = useState(0);
  const current = images[i];
  return (
    <div className="space-y-3">
      <div className="aspect-square overflow-hidden rounded-2xl bg-cream-100">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current.url} alt={current.altText ?? name} className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-8xl" aria-hidden>
            {fallback}
          </div>
        )}
      </div>
      {images.length > 1 ? (
        <div className="flex gap-2 overflow-x-auto">
          {images.map((img, idx) => (
            <button key={img.id} type="button" onClick={() => setI(idx)} aria-label={`Show image ${idx + 1}`} aria-current={idx === i} className={`size-16 shrink-0 overflow-hidden rounded-lg ring-2 ${idx === i ? "ring-brand-500" : "ring-transparent"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
