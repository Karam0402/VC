import type { SessionUser } from "@erp/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import { registerForPush, unregisterPush } from "./push";

type Status = "loading" | "signedIn" | "signedOut";
interface AuthValue {
  status: Status;
  user: SessionUser | null;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const qc = useQueryClient();

  const reload = useCallback(async () => {
    try {
      setUser(await api.auth.session());
      setStatus("signedIn");
      void registerForPush();
    } catch {
      setUser(null);
      setStatus("signedOut");
    }
  }, []);

  useEffect(() => {
    api.auth.restore().then((ok) => (ok ? reload() : setStatus("signedOut")));
    return api.http.onAuthChange((on) => {
      if (!on) {
        setUser(null);
        setStatus("signedOut");
        qc.removeQueries({ queryKey: ["me"] });
      }
    });
  }, [reload, qc]);

  const value = useMemo<AuthValue>(
    () => ({
      status,
      user,
      reload,
      signOut: async () => {
        await unregisterPush();
        await api.auth.logout();
        qc.removeQueries({ queryKey: ["me"] });
      },
    }),
    [status, user, reload, qc],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
