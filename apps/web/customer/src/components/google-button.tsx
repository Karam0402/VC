"use client";
import { useEffect, useRef } from "react";

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

type GoogleId = {
  accounts: { id: { initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void; renderButton(el: HTMLElement, o: Record<string, unknown>): void } };
};

/** Google Identity Services button. Hidden unless NEXT_PUBLIC_GOOGLE_CLIENT_ID is set. */
export function GoogleButton({ onToken }: { onToken: (idToken: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onToken);
  cb.current = onToken;
  useEffect(() => {
    if (!CLIENT_ID || !ref.current) return;
    const el = ref.current;
    const render = () => {
      const g = (window as unknown as { google?: GoogleId }).google;
      if (!g) return;
      g.accounts.id.initialize({ client_id: CLIENT_ID, callback: (r) => cb.current(r.credential) });
      g.accounts.id.renderButton(el, { theme: "outline", size: "large", width: 320, text: "continue_with" });
    };
    if ((window as unknown as { google?: GoogleId }).google) return render();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = render;
    document.head.appendChild(s);
  }, []);
  if (!CLIENT_ID) return null;
  return <div ref={ref} className="flex justify-center" />;
}
