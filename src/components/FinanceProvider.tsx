"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loadFinanceData } from "@/lib/data";
import type { FinanceData, Scope } from "@/lib/types";

interface Ctx {
  sb: SupabaseClient;
  data: FinanceData | null;
  error: string | null;
  scope: Scope;
  setScope: (s: Scope) => void;
  reload: () => Promise<void>;
}

const FinanceCtx = createContext<Ctx | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [data, setData] = useState<FinanceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScopeState] = useState<Scope>(() => (typeof window !== "undefined" && localStorage.getItem("capital.scope")) || "all");

  const reload = useCallback(async () => {
    try {
      setData(await loadFinanceData(sb));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [sb]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial vinda do Supabase
    reload();
    // Outras abas/telas: recarrega quando a janela volta ao foco
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    window.addEventListener("capital:changed", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("capital:changed", onFocus);
    };
  }, [reload]);

  const setScope = (s: Scope) => {
    setScopeState(s);
    localStorage.setItem("capital.scope", s);
  };

  // Se o ambiente salvo não existir mais, volta ao consolidado
  const validScope = scope !== "all" && data && !data.entities.some((e) => e.id === scope) ? "all" : scope;

  return <FinanceCtx.Provider value={{ sb, data, error, scope: validScope, setScope, reload }}>{children}</FinanceCtx.Provider>;
}

export function useFinance() {
  const c = useContext(FinanceCtx);
  if (!c) throw new Error("useFinance fora do FinanceProvider");
  return c;
}

/** Avisa todas as telas que os dados mudaram. */
export const notifyChanged = () => window.dispatchEvent(new Event("capital:changed"));
