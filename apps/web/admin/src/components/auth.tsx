"use client";
import type { SessionUser } from "@erp/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";

type Status = "loading" | "signedIn" | "signedOut";
interface AuthValue {
  status: Status;
  user: SessionUser | null;
  perms: ReadonlySet<string>;
  can: (...any: string[]) => boolean;
  reload: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const qc = useQueryClient();
  const router = useRouter();
  const path = usePathname();

  const reload = useCallback(async () => {
    try {
      const u = await api.auth.session();
      if (u.type === "CUSTOMER") {
        // Customer accounts never get into the back office.
        await api.auth.logout();
        throw new Error("customer");
      }
      setUser(u);
      setStatus("signedIn");
      return true;
    } catch {
      setUser(null);
      setStatus("signedOut");
      return false;
    }
  }, []);

  useEffect(() => {
    let live = true;
    api.auth.restore().then((ok) => {
      if (!live) return;
      if (ok) void reload();
      else setStatus("signedOut");
    });
    const off = api.http.onAuthChange((on) => {
      if (!on) {
        setUser(null);
        setStatus("signedOut");
        qc.clear();
      }
    });
    return () => {
      live = false;
      off();
    };
  }, [reload, qc]);

  useEffect(() => {
    if (status === "signedOut" && path !== "/login") router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [status, path, router]);

  const value = useMemo<AuthValue>(() => {
    const perms = new Set(user?.permissions ?? []);
    return {
      status,
      user,
      perms,
      can: (...any) => any.some((p) => perms.has(p)),
      reload,
      signOut: async () => {
        await api.auth.logout();
        qc.clear();
        router.replace("/login");
      },
    };
  }, [status, user, reload, qc, router]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
