"use client";
import type { AuthResponse, SessionUser } from "@erp/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";

type Status = "loading" | "signedIn" | "signedOut";

interface AuthValue {
  status: Status;
  user: SessionUser | null;
  /** Call after any api.auth.* sign-in; loads the session user. */
  signedIn: (res: AuthResponse) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const qc = useQueryClient();
  const router = useRouter();

  const reload = useCallback(async () => {
    try {
      setUser(await api.auth.session());
      setStatus("signedIn");
    } catch {
      setUser(null);
      setStatus("signedOut");
    }
  }, []);

  useEffect(() => {
    // Restore from the refresh cookie on first load.
    let live = true;
    api.auth.restore().then(async (ok) => {
      if (!live) return;
      if (ok) await reload();
      else setStatus("signedOut");
    });
    const off = api.http.onAuthChange((on) => {
      if (!on) {
        setUser(null);
        setStatus("signedOut");
        qc.removeQueries({ queryKey: ["me"] });
      }
    });
    return () => {
      live = false;
      off();
    };
  }, [reload, qc]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      reload,
      signedIn: async () => {
        await reload();
      },
      signOut: async () => {
        await api.auth.logout();
        qc.removeQueries({ queryKey: ["me"] });
        router.push("/");
      },
    }),
    [status, user, reload, qc, router],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

/** Redirect to /login when signed out; returns true once the user is known to be signed in. */
export function useRequireAuth(): boolean {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (status === "signedOut") router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [status, router]);
  return status === "signedIn";
}
