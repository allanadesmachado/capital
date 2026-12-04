import type { SupabaseClient } from "@supabase/supabase-js";
import type { FinanceData } from "./types";

const NUMERIC: Record<string, string[]> = {
  accounts: ["opening_balance", "credit_limit"],
  transactions: ["amount"],
  goals: ["target_amount", "initial_amount", "monthly_plan"],
  goal_contributions: ["amount"],
  assets: ["value"],
  liabilities: ["balance", "monthly_payment", "interest_rate_monthly"],
  profiles: ["monthly_income_estimate", "monthly_expense_estimate", "confirm_threshold"],
};

function coerce<T>(table: string, rows: Record<string, unknown>[]): T[] {
  const cols = NUMERIC[table] ?? [];
  return rows.map((r) => {
    for (const c of cols) if (r[c] != null) r[c] = Number(r[c]);
    return r as T;
  });
}

/** Busca todas as linhas (o Supabase devolve no máximo 1000 por vez). */
async function fetchAll<T>(sb: SupabaseClient, table: string, filter?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: Record<string, unknown>[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let q = sb.from(table).select("*").range(from, from + size - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < size) break;
  }
  return coerce<T>(table, out);
}

/** Carrega tudo o que os cálculos precisam. O RLS garante que só vêm dados do usuário logado. */
export async function loadFinanceData(sb: SupabaseClient): Promise<FinanceData> {
  const [profiles, entities, accounts, categories, transactions, goals, contributions, assets, liabilities, rules] = await Promise.all([
    fetchAll<FinanceData["profile"]>(sb, "profiles"),
    fetchAll<FinanceData["entities"][number]>(sb, "entities", (q) => q.order("created_at")),
    fetchAll<FinanceData["accounts"][number]>(sb, "accounts", (q) => q.order("created_at")),
    fetchAll<FinanceData["categories"][number]>(sb, "categories", (q) => q.order("name")),
    fetchAll<FinanceData["transactions"][number]>(sb, "transactions", (q) => q.is("deleted_at", null).order("occurred_on", { ascending: false }).order("created_at", { ascending: false })),
    fetchAll<FinanceData["goals"][number]>(sb, "goals", (q) => q.order("created_at")),
    fetchAll<FinanceData["contributions"][number]>(sb, "goal_contributions", (q) => q.order("occurred_on")),
    fetchAll<FinanceData["assets"][number]>(sb, "assets"),
    fetchAll<FinanceData["liabilities"][number]>(sb, "liabilities"),
    fetchAll<FinanceData["rules"][number]>(sb, "category_rules"),
  ]);
  return { profile: profiles[0] ?? null, entities, accounts, categories, transactions, goals, contributions, assets, liabilities, rules };
}
