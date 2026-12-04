/**
 * Motor de cálculos do CAPITAL.
 * Funções puras e determinísticas: a IA nunca calcula valores, ela chama estas funções.
 *
 * Regras anti-dupla contagem:
 * - Só `income` e `expense` entram no resultado do mês.
 * - Compra no cartão = despesa na data da compra (o cartão fica negativo = dívida).
 * - Pagamento de fatura (`card_payment`) = movimento entre contas, não é despesa.
 * - Aporte (`investment`) e compra de bem (`asset_purchase`) mudam a composição do patrimônio, não são consumo.
 * - Transferência entre contas do mesmo ambiente é neutra. Entre ambientes (MAUV -> Pessoal) aparece como
 *   receita no ambiente que recebe e saída no que envia, e é neutra no consolidado.
 * - Metas são "reservas" sobre o dinheiro das contas: nunca somam ao patrimônio.
 */
import type {
  Account,
  Category,
  FinanceData,
  Goal,
  GoalContribution,
  Scope,
  Transaction,
} from "./types";
import { LIQUID_TYPES } from "./types";

// ---------------------------------------------------------------- datas
export const toISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const parseISO = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
export const endOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
export const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), 28));
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const monthKey = (d: Date | string) => (typeof d === "string" ? d.slice(0, 7) : toISO(d).slice(0, 7));

/** Meses (fracionários) entre duas datas. */
export function monthsBetween(a: Date, b: Date) {
  return (b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24 * 30.4375);
}

export type PeriodKey = "day" | "week" | "month" | "quarter" | "year";

export function periodRange(period: PeriodKey, ref: Date = new Date()) {
  const y = ref.getFullYear();
  const m = ref.getMonth();
  switch (period) {
    case "day":
      return { start: new Date(y, m, ref.getDate()), end: new Date(y, m, ref.getDate()) };
    case "week": {
      const dow = (ref.getDay() + 6) % 7; // segunda = 0
      const start = new Date(y, m, ref.getDate() - dow);
      return { start, end: addDays(start, 6) };
    }
    case "month":
      return { start: new Date(y, m, 1), end: new Date(y, m + 1, 0) };
    case "quarter": {
      const q = Math.floor(m / 3) * 3;
      return { start: new Date(y, q, 1), end: new Date(y, q + 3, 0) };
    }
    case "year":
      return { start: new Date(y, 0, 1), end: new Date(y, 11, 31) };
  }
}

/** Período imediatamente anterior, do mesmo tamanho, para comparação. */
export function previousRange(period: PeriodKey, ref: Date = new Date()) {
  const { start } = periodRange(period, ref);
  const prevRef =
    period === "day" ? addDays(start, -1)
    : period === "week" ? addDays(start, -7)
    : period === "month" ? new Date(start.getFullYear(), start.getMonth() - 1, 1)
    : period === "quarter" ? new Date(start.getFullYear(), start.getMonth() - 3, 1)
    : new Date(start.getFullYear() - 1, 0, 1);
  return periodRange(period, prevRef);
}

// ---------------------------------------------------------------- utilidades
export const round2 = (n: number) => Math.round(n * 100) / 100;
const active = (t: Transaction) => t.status === "confirmed" && !t.deleted_at;
const inRange = (iso: string, start: Date, end: Date) => iso >= toISO(start) && iso <= toISO(end);

export function indexBy<T extends { id: string }>(rows: T[]) {
  return new Map(rows.map((r) => [r.id, r]));
}

export function topCategory(catId: string | null, cats: Map<string, Category>) {
  if (!catId) return null;
  const c = cats.get(catId);
  if (!c) return null;
  return c.parent_id ? cats.get(c.parent_id) ?? c : c;
}

export function categoryLabel(catId: string | null, cats: Map<string, Category>) {
  if (!catId) return "Sem categoria";
  const c = cats.get(catId);
  if (!c) return "Sem categoria";
  const p = c.parent_id ? cats.get(c.parent_id) : null;
  return p ? `${p.name} › ${c.name}` : c.name;
}

const inScope = (entityId: string, scope: Scope) => scope === "all" || entityId === scope;

// ---------------------------------------------------------------- efeito no resultado
export interface ResultEffect {
  income: number;
  expense: number;
}

/** Quanto uma movimentação conta como receita/despesa para um escopo. */
export function resultEffect(t: Transaction, scope: Scope, accounts: Map<string, Account>): ResultEffect {
  if (!active(t)) return { income: 0, expense: 0 };
  if (t.kind === "income") return inScope(t.entity_id, scope) ? { income: t.amount, expense: 0 } : { income: 0, expense: 0 };
  if (t.kind === "expense") return inScope(t.entity_id, scope) ? { income: 0, expense: t.amount } : { income: 0, expense: 0 };
  if (t.kind === "transfer" && scope !== "all" && t.to_account_id) {
    const from = accounts.get(t.account_id)?.entity_id;
    const to = accounts.get(t.to_account_id)?.entity_id;
    if (from && to && from !== to) {
      if (to === scope) return { income: t.amount, expense: 0 };
      if (from === scope) return { income: 0, expense: t.amount };
    }
  }
  return { income: 0, expense: 0 };
}

// ---------------------------------------------------------------- saldos
/** Saldo de cada conta até a data (inclusive). */
export function accountBalances(data: Pick<FinanceData, "accounts" | "transactions">, until?: Date) {
  const limit = until ? toISO(until) : "9999-12-31";
  const bal = new Map<string, number>();
  const openedOn = new Map<string, string>();
  for (const a of data.accounts) {
    bal.set(a.id, a.opening_date <= limit ? Number(a.opening_balance) : 0);
    openedOn.set(a.id, a.opening_date);
  }
  for (const t of data.transactions) {
    if (!active(t) || t.occurred_on > limit) continue;
    const amt = Number(t.amount);
    // O saldo inicial já inclui o que aconteceu antes da data dele: só movimentos a partir dela alteram o saldo.
    const add = (id: string | null, v: number) =>
      id && bal.has(id) && t.occurred_on >= (openedOn.get(id) ?? "") && bal.set(id, (bal.get(id) ?? 0) + v);
    switch (t.kind) {
      case "income":
        add(t.account_id, amt);
        break;
      case "expense":
      case "asset_purchase":
        add(t.account_id, -amt);
        break;
      default:
        add(t.account_id, -amt);
        add(t.to_account_id, amt);
    }
  }
  for (const [k, v] of bal) bal.set(k, round2(v));
  return bal;
}

export interface Position {
  available: number; // contas líquidas (corrente, poupança, dinheiro, carteira)
  invested: number; // contas de investimento
  cardDebt: number; // faturas em aberto (positivo)
  otherAssets: number; // bens cadastrados
  otherLiabilities: number; // empréstimos, financiamentos, impostos
  netWorth: number;
  byAccount: { account: Account; balance: number }[];
}

export function position(data: FinanceData, scope: Scope, until?: Date): Position {
  const bal = accountBalances(data, until);
  const limit = until ? toISO(until) : "9999-12-31";
  let available = 0, invested = 0, cardDebt = 0, cardCredit = 0;
  const byAccount: Position["byAccount"] = [];
  for (const a of data.accounts) {
    if (!inScope(a.entity_id, scope)) continue;
    const b = bal.get(a.id) ?? 0;
    if (!a.archived || b !== 0) byAccount.push({ account: a, balance: b });
    if (LIQUID_TYPES.includes(a.type)) available += b;
    else if (a.type === "investment") invested += b;
    else if (a.type === "credit_card") {
      if (b < 0) cardDebt += -b;
      else cardCredit += b;
    }
  }
  const otherAssets = data.assets
    .filter((x) => !x.archived && inScope(x.entity_id, scope) && (!x.acquired_on || x.acquired_on <= limit))
    .reduce((s, x) => s + Number(x.value), 0);
  const otherLiabilities = data.liabilities
    .filter((x) => !x.archived && inScope(x.entity_id, scope))
    .reduce((s, x) => s + Number(x.balance), 0);
  const netWorth = available + invested + cardCredit - cardDebt + otherAssets - otherLiabilities;
  return {
    available: round2(available),
    invested: round2(invested),
    cardDebt: round2(cardDebt),
    otherAssets: round2(otherAssets),
    otherLiabilities: round2(otherLiabilities),
    netWorth: round2(netWorth),
    byAccount,
  };
}

// ---------------------------------------------------------------- resumo de período
export interface CategoryTotal {
  categoryId: string | null;
  name: string;
  total: number;
  share: number;
}

export interface PeriodSummary {
  start: string;
  end: string;
  income: number;
  expense: number;
  result: number;
  savingsRate: number | null; // resultado / receitas
  expensesByCategory: CategoryTotal[];
  incomeByCategory: CategoryTotal[];
  invested: number; // aportes em investimentos no período (não é despesa)
  count: number;
}

export function summarize(data: FinanceData, scope: Scope, start: Date, end: Date): PeriodSummary {
  const accounts = indexBy(data.accounts);
  const cats = indexBy(data.categories);
  let income = 0, expense = 0, invested = 0, count = 0;
  const expCat = new Map<string, number>();
  const incCat = new Map<string, number>();
  for (const t of data.transactions) {
    if (!active(t) || !inRange(t.occurred_on, start, end)) continue;
    const eff = resultEffect(t, scope, accounts);
    if (t.kind === "investment" && inScope(t.entity_id, scope)) invested += Number(t.amount);
    if (!eff.income && !eff.expense) continue;
    count++;
    const top = topCategory(t.category_id, cats);
    const key = top?.id ?? "none";
    if (eff.income) {
      income += eff.income;
      incCat.set(key, (incCat.get(key) ?? 0) + eff.income);
    }
    if (eff.expense) {
      expense += eff.expense;
      expCat.set(key, (expCat.get(key) ?? 0) + eff.expense);
    }
  }
  const toList = (m: Map<string, number>, total: number): CategoryTotal[] =>
    [...m.entries()]
      .map(([id, v]) => ({
        categoryId: id === "none" ? null : id,
        name: id === "none" ? "Sem categoria" : cats.get(id)?.name ?? "Sem categoria",
        total: round2(v),
        share: total ? v / total : 0,
      }))
      .sort((a, b) => b.total - a.total);
  return {
    start: toISO(start),
    end: toISO(end),
    income: round2(income),
    expense: round2(expense),
    result: round2(income - expense),
    savingsRate: income > 0 ? (income - expense) / income : null,
    expensesByCategory: toList(expCat, expense),
    incomeByCategory: toList(incCat, income),
    invested: round2(invested),
    count,
  };
}

export interface MonthPoint {
  month: string; // YYYY-MM
  income: number;
  expense: number;
  result: number;
  savingsRate: number | null;
  netWorth: number;
  goalContributions: number;
}

/** Série mensal (últimos N meses, incluindo o atual). */
export function monthlySeries(data: FinanceData, scope: Scope, months = 12, ref = new Date()): MonthPoint[] {
  const out: MonthPoint[] = [];
  const scopedGoals = new Set(data.goals.filter((g) => inScope(g.entity_id, scope)).map((g) => g.id));
  for (let i = months - 1; i >= 0; i--) {
    const s = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
    const e = endOfMonth(s);
    const sum = summarize(data, scope, s, e);
    const pos = position(data, scope, e > ref ? ref : e);
    const contrib = data.contributions
      .filter((c) => scopedGoals.has(c.goal_id) && monthKey(c.occurred_on) === monthKey(s))
      .reduce((a, c) => a + Number(c.amount), 0);
    out.push({
      month: monthKey(s),
      income: sum.income,
      expense: sum.expense,
      result: sum.result,
      savingsRate: sum.savingsRate,
      netWorth: pos.netWorth,
      goalContributions: round2(contrib),
    });
  }
  return out;
}

// ---------------------------------------------------------------- capacidade de poupança
export interface Capacity {
  monthly: number; // capacidade mensal de acumulação (pode ser negativa)
  avgIncome: number;
  avgExpense: number;
  basis: "historico" | "mes_atual" | "estimativa" | "sem_dados";
  months: string[];
  note: string;
}

/** Média dos últimos 3 meses completos com movimentações. Sem histórico, usa estimativa declarada. */
export function capacity(data: FinanceData, scope: Scope, ref = new Date()): Capacity {
  const months: { key: string; income: number; expense: number }[] = [];
  for (let i = 1; i <= 6 && months.length < 3; i++) {
    const s = new Date(ref.getFullYear(), ref.getMonth() - i, 1);
    const sum = summarize(data, scope, s, endOfMonth(s));
    if (sum.count > 0) months.push({ key: monthKey(s), income: sum.income, expense: sum.expense });
  }
  if (months.length) {
    const avgIncome = months.reduce((a, m) => a + m.income, 0) / months.length;
    const avgExpense = months.reduce((a, m) => a + m.expense, 0) / months.length;
    return {
      monthly: round2(avgIncome - avgExpense),
      avgIncome: round2(avgIncome),
      avgExpense: round2(avgExpense),
      basis: "historico",
      months: months.map((m) => m.key),
      note: `Média real de ${months.length} ${months.length === 1 ? "mês completo" : "meses completos"} (${months.map((m) => m.key).join(", ")}).`,
    };
  }
  const p = data.profile;
  if (p?.monthly_income_estimate != null && p?.monthly_expense_estimate != null) {
    const inc = Number(p.monthly_income_estimate), exp = Number(p.monthly_expense_estimate);
    return {
      monthly: round2(inc - exp),
      avgIncome: inc,
      avgExpense: exp,
      basis: "estimativa",
      months: [],
      note: "Ainda não há um mês completo registrado: usando a renda e os gastos que você informou nas Configurações (estimativa).",
    };
  }
  const cur = summarize(data, scope, startOfMonth(ref), ref);
  if (cur.count > 0) {
    return {
      monthly: cur.result,
      avgIncome: cur.income,
      avgExpense: cur.expense,
      basis: "mes_atual",
      months: [monthKey(ref)],
      note: "Baseado apenas no mês atual, ainda incompleto. Os números vão ficar mais confiáveis com o tempo.",
    };
  }
  return { monthly: 0, avgIncome: 0, avgExpense: 0, basis: "sem_dados", months: [], note: "Ainda não há dados suficientes para calcular sua capacidade de poupança." };
}

// ---------------------------------------------------------------- metas
export function goalAccumulated(goal: Goal, contributions: GoalContribution[]) {
  return round2(
    Number(goal.initial_amount) +
      contributions.filter((c) => c.goal_id === goal.id).reduce((a, c) => a + Number(c.amount), 0),
  );
}

export type GoalHealth = "em_dia" | "atrasada" | "concluida" | "pausada" | "sem_prazo";

export interface GoalMetrics {
  goal: Goal;
  accumulated: number;
  remaining: number;
  progress: number; // 0..1
  monthsLeft: number | null;
  requiredMonthly: number | null;
  requiredWeekly: number | null;
  shareOfIncome: number | null;
  pace: number; // ritmo atual (aporte planejado ou média dos últimos 3 meses)
  paceBasis: "planejado" | "media_3m" | "nenhum";
  monthsAtPace: number | null;
  etaAtPace: string | null;
  health: GoalHealth;
  behindBy: number; // quanto falta para estar em dia hoje
  contributedThisMonth: number;
}

export function goalMetrics(goal: Goal, data: FinanceData, cap: Capacity, ref = new Date()): GoalMetrics {
  const accumulated = goalAccumulated(goal, data.contributions);
  const target = Number(goal.target_amount);
  const remaining = round2(Math.max(0, target - accumulated));
  const progress = Math.min(1, accumulated / target);
  const contribs = data.contributions.filter((c) => c.goal_id === goal.id);

  const threeAgo = toISO(new Date(ref.getFullYear(), ref.getMonth() - 3, 1));
  const lastMonth = toISO(endOfMonth(new Date(ref.getFullYear(), ref.getMonth() - 1, 1)));
  const recent = contribs.filter((c) => c.occurred_on >= threeAgo && c.occurred_on <= lastMonth).reduce((a, c) => a + Number(c.amount), 0);
  const startedMonthsAgo = Math.max(1, Math.min(3, Math.round(monthsBetween(parseISO(goal.start_date), startOfMonth(ref)))));
  const avg3 = recent / startedMonthsAgo;
  const pace = goal.monthly_plan ? Number(goal.monthly_plan) : avg3 > 0 ? avg3 : 0;
  const paceBasis = goal.monthly_plan ? "planejado" : avg3 > 0 ? "media_3m" : "nenhum";

  let monthsLeft: number | null = null, requiredMonthly: number | null = null, requiredWeekly: number | null = null;
  let behindBy = 0;
  if (goal.target_date) {
    const td = parseISO(goal.target_date);
    monthsLeft = Math.max(0, monthsBetween(ref, td));
    const m = Math.max(1, Math.ceil(monthsLeft));
    requiredMonthly = round2(remaining / m);
    requiredWeekly = round2((requiredMonthly * 12) / 52);
    const total = monthsBetween(parseISO(goal.start_date), td);
    const elapsed = monthsBetween(parseISO(goal.start_date), ref);
    if (total > 0 && elapsed > 0) {
      const expected = Number(goal.initial_amount) + (target - Number(goal.initial_amount)) * Math.min(1, elapsed / total);
      behindBy = round2(Math.max(0, expected - accumulated));
    }
  }

  const monthsAtPace = remaining === 0 ? 0 : pace > 0 ? Math.ceil(remaining / pace) : null;
  const etaAtPace = monthsAtPace != null ? toISO(addMonths(ref, monthsAtPace)) : null;

  let health: GoalHealth;
  if (goal.status === "done" || remaining === 0) health = "concluida";
  else if (goal.status === "paused") health = "pausada";
  else if (!goal.target_date) health = "sem_prazo";
  else if (behindBy > target * 0.02 || (monthsLeft !== null && monthsLeft <= 0)) health = "atrasada";
  else health = "em_dia";

  const thisMonth = monthKey(ref);
  return {
    goal,
    accumulated,
    remaining,
    progress,
    monthsLeft: monthsLeft === null ? null : Math.round(monthsLeft * 10) / 10,
    requiredMonthly,
    requiredWeekly,
    shareOfIncome: requiredMonthly != null && cap.avgIncome > 0 ? requiredMonthly / cap.avgIncome : null,
    pace: round2(pace),
    paceBasis,
    monthsAtPace,
    etaAtPace,
    health,
    behindBy,
    contributedThisMonth: round2(contribs.filter((c) => monthKey(c.occurred_on) === thisMonth).reduce((a, c) => a + Number(c.amount), 0)),
  };
}

export interface GoalsOverview {
  metrics: GoalMetrics[];
  totalTarget: number;
  totalAccumulated: number;
  totalRemaining: number;
  contributedThisMonth: number;
  completed: number;
  totalRequiredMonthly: number;
  overlapsNote: string | null;
  next: GoalMetrics[];
}

/** Visão consolidada. Metas sobrepostas (overlaps_goal_id) não são somadas duas vezes. */
export function goalsOverview(data: FinanceData, scope: Scope, ref = new Date()): GoalsOverview {
  const cap = capacity(data, scope, ref);
  const goals = data.goals.filter((g) => inScope(g.entity_id, scope));
  const metrics = goals.map((g) => goalMetrics(g, data, cap, ref));
  const counted = metrics.filter((m) => !m.goal.overlaps_goal_id || !goals.some((g) => g.id === m.goal.overlaps_goal_id));
  const overlapping = metrics.filter((m) => !counted.includes(m));
  const activeM = metrics.filter((m) => m.goal.status === "active" && m.health !== "concluida");
  return {
    metrics,
    totalTarget: round2(counted.reduce((a, m) => a + Number(m.goal.target_amount), 0)),
    totalAccumulated: round2(counted.reduce((a, m) => a + m.accumulated, 0)),
    totalRemaining: round2(counted.reduce((a, m) => a + m.remaining, 0)),
    contributedThisMonth: round2(counted.reduce((a, m) => a + m.contributedThisMonth, 0)),
    completed: metrics.filter((m) => m.health === "concluida").length,
    totalRequiredMonthly: round2(activeM.filter((m) => counted.includes(m)).reduce((a, m) => a + (m.requiredMonthly ?? 0), 0)),
    overlapsNote: overlapping.length
      ? `${overlapping.map((m) => m.goal.name).join(", ")} ${overlapping.length === 1 ? "representa" : "representam"} o mesmo dinheiro de outra meta e não ${overlapping.length === 1 ? "foi somada" : "foram somadas"} nos totais.`
      : null,
    next: activeM.filter((m) => m.monthsAtPace != null).sort((a, b) => (a.monthsAtPace ?? 0) - (b.monthsAtPace ?? 0)).slice(0, 3),
  };
}

/** Dinheiro das contas líquidas já reservado para metas (sem contar metas sobrepostas). */
export function reservedInGoals(data: FinanceData, scope: Scope) {
  const accounts = indexBy(data.accounts);
  const goals = data.goals.filter((g) => inScope(g.entity_id, scope) && g.status !== "done");
  let total = 0;
  for (const g of goals) {
    if (g.overlaps_goal_id && goals.some((o) => o.id === g.overlaps_goal_id)) continue;
    const acc = g.linked_account_id ? accounts.get(g.linked_account_id) : null;
    if (acc && !LIQUID_TYPES.includes(acc.type)) continue; // está em investimento: já fora do saldo disponível
    total += goalAccumulated(g, data.contributions);
  }
  return round2(total);
}

// ---------------------------------------------------------------- distribuição entre metas
export interface Allocation {
  goalId: string;
  name: string;
  required: number;
  allocated: number;
  gap: number;
  reason: string;
}

export interface AllocationPlan {
  capacity: number;
  totalRequired: number;
  allocations: Allocation[];
  shortfall: number;
  leftover: number;
  note: string;
}

/**
 * Distribui a capacidade mensal real entre as metas ativas.
 * Ordem: reserva de emergência primeiro, depois prioridade (5 = mais alta), depois prazo mais próximo.
 * Nunca distribui mais do que a capacidade.
 */
export function allocate(metrics: GoalMetrics[], monthlyCapacity: number): AllocationPlan {
  const list = metrics
    .filter((m) => m.goal.status === "active" && m.health !== "concluida")
    .sort((a, b) => {
      const ea = a.goal.category === "Reserva de emergência" ? 1 : 0;
      const eb = b.goal.category === "Reserva de emergência" ? 1 : 0;
      if (ea !== eb) return eb - ea;
      if (a.goal.priority !== b.goal.priority) return b.goal.priority - a.goal.priority;
      return (a.goal.target_date ?? "9999") < (b.goal.target_date ?? "9999") ? -1 : 1;
    });
  let left = Math.max(0, monthlyCapacity);
  const allocations: Allocation[] = list.map((m) => {
    const required = m.requiredMonthly ?? (m.goal.monthly_plan ? Number(m.goal.monthly_plan) : m.remaining / 12);
    const allocated = round2(Math.min(required, left));
    left = round2(left - allocated);
    return {
      goalId: m.goal.id,
      name: m.goal.name,
      required: round2(required),
      allocated,
      gap: round2(required - allocated),
      reason:
        m.goal.category === "Reserva de emergência" ? "Reserva de emergência vem primeiro: protege todas as outras metas."
        : `Prioridade ${m.goal.priority}${m.goal.target_date ? `, prazo ${m.goal.target_date}` : ", sem prazo"}.`,
    };
  });
  const totalRequired = round2(allocations.reduce((a, x) => a + x.required, 0));
  const shortfall = round2(Math.max(0, totalRequired - Math.max(0, monthlyCapacity)));
  return {
    capacity: round2(monthlyCapacity),
    totalRequired,
    allocations,
    shortfall,
    leftover: left,
    note:
      monthlyCapacity <= 0 ? "Sua capacidade de acumulação atual é zero ou negativa: nenhum aporte foi presumido."
      : shortfall > 0 ? `As metas pedem ${totalRequired.toFixed(2)} por mês, mas a capacidade real é ${monthlyCapacity.toFixed(2)}. Faltam ${shortfall.toFixed(2)} por mês: vale rever prazos ou prioridades.`
      : "A capacidade atual cobre todos os aportes necessários.",
  };
}

// ---------------------------------------------------------------- simulador
export interface SimInput {
  target: number;
  initial: number;
  monthly: number;
  rateMonthly: number; // ex.: 0.008 = 0,8% ao mês
  maxMonths?: number;
}

export interface SimResult {
  months: number | null; // null = não alcança no horizonte
  series: { month: number; balance: number }[];
  totalContributed: number;
  totalYield: number;
}

export function simulate({ target, initial, monthly, rateMonthly, maxMonths = 600 }: SimInput): SimResult {
  let bal = initial;
  const series = [{ month: 0, balance: round2(bal) }];
  let months: number | null = bal >= target ? 0 : null;
  let contributed = initial;
  for (let m = 1; m <= maxMonths && months === null; m++) {
    bal = bal * (1 + rateMonthly) + monthly;
    contributed += monthly;
    series.push({ month: m, balance: round2(bal) });
    if (bal >= target) months = m;
  }
  return { months, series, totalContributed: round2(contributed), totalYield: round2(bal - contributed) };
}

/** Aporte mensal necessário para chegar a `target` em `n` meses com rendimento `r`. */
export function requiredMonthlyFor(target: number, initial: number, n: number, r: number) {
  if (n <= 0) return Math.max(0, target - initial);
  if (r === 0) return round2(Math.max(0, (target - initial) / n));
  const g = Math.pow(1 + r, n);
  return round2(Math.max(0, ((target - initial * g) * r) / (g - 1)));
}

export interface Scenario {
  key: "conservador" | "realista" | "otimista";
  label: string;
  rateMonthly: number;
  contributionFactor: number;
  assumptions: string;
  result: SimResult;
}

export type ScenarioConfig = Record<"conservador" | "realista" | "otimista", { rateMonthly: number; contributionFactor: number }>;

export const DEFAULT_SCENARIOS: ScenarioConfig = {
  conservador: { rateMonthly: 0.005, contributionFactor: 0.85 },
  realista: { rateMonthly: 0.008, contributionFactor: 1 },
  otimista: { rateMonthly: 0.009, contributionFactor: 1.1 },
};

export function scenarios(base: Omit<SimInput, "rateMonthly">, cfg: ScenarioConfig = DEFAULT_SCENARIOS): Scenario[] {
  const pct = (r: number) => `${(r * 100).toFixed(1).replace(".", ",")}% ao mês`;
  return (["conservador", "realista", "otimista"] as const).map((key) => {
    const c = cfg[key];
    const monthly = base.monthly * c.contributionFactor;
    return {
      key,
      label: key[0].toUpperCase() + key.slice(1),
      rateMonthly: c.rateMonthly,
      contributionFactor: c.contributionFactor,
      assumptions: `Rendimento de ${pct(c.rateMonthly)} e aportes de ${Math.round(c.contributionFactor * 100)}% do planejado. Hipótese, não promessa de rentabilidade.`,
      result: simulate({ ...base, monthly, rateMonthly: c.rateMonthly }),
    };
  });
}

// ---------------------------------------------------------------- decisão de compra
export interface Affordability {
  price: number;
  installments: number;
  available: number;
  reservedInGoals: number;
  freeCash: number;
  freeAfter: number;
  emergencyTarget: number;
  emergencyAccumulated: number;
  emergencyComplete: boolean;
  monthlyCapacity: number;
  capacityAfterInstallment: number;
  goalsDelayMonths: number | null;
  verdict: "confortavel" | "atencao" | "nao_recomendado";
  reasons: string[];
}

export function affordability(data: FinanceData, scope: Scope, price: number, installments = 1, essential = false, ref = new Date()): Affordability {
  const pos = position(data, scope);
  const reserved = reservedInGoals(data, scope);
  const cap = capacity(data, scope, ref);
  const free = round2(pos.available - reserved);
  const emergencyGoal = data.goals.find((g) => inScope(g.entity_id, scope) && g.category === "Reserva de emergência" && g.status !== "paused");
  const months = data.profile?.emergency_months ?? 6;
  const emergencyTarget = emergencyGoal ? Number(emergencyGoal.target_amount) : round2(cap.avgExpense * months);
  const emergencyAccumulated = emergencyGoal ? goalAccumulated(emergencyGoal, data.contributions) : 0;
  const emergencyComplete = emergencyTarget > 0 && emergencyAccumulated >= emergencyTarget;
  const upfront = installments > 1 ? 0 : price;
  const installment = installments > 1 ? price / installments : 0;
  const freeAfter = round2(free - upfront);
  const capAfter = round2(cap.monthly - installment);
  const delay = cap.monthly > 0 ? Math.ceil(price / cap.monthly) : null;

  const reasons: string[] = [];
  let score = 0;
  if (upfront > 0 && freeAfter < 0) {
    reasons.push(`À vista, a compra usaria ${Math.abs(freeAfter).toFixed(2)} além do dinheiro livre (saldo disponível menos o que já está reservado para metas).`);
    score += 2;
  }
  if (installments > 1 && capAfter < 0) {
    reasons.push(`A parcela de ${installment.toFixed(2)} é maior que sua capacidade mensal atual de ${cap.monthly.toFixed(2)}.`);
    score += 2;
  } else if (installments > 1 && cap.monthly > 0 && installment > cap.monthly * 0.5) {
    reasons.push(`A parcela consumiria ${Math.round((installment / cap.monthly) * 100)}% da sua capacidade de poupança por ${installments} meses.`);
    score += 1;
  }
  if (!essential && !emergencyComplete) {
    reasons.push(
      emergencyTarget > 0
        ? `Sua reserva de emergência está em ${emergencyAccumulated.toFixed(2)} de ${emergencyTarget.toFixed(2)}. Para compras não essenciais, ela vem antes.`
        : "Você ainda não tem uma reserva de emergência definida.",
    );
    score += 1;
  }
  if (delay != null && delay > 0) reasons.push(`Equivale a cerca de ${delay} ${delay === 1 ? "mês" : "meses"} da sua capacidade de poupança: as metas atrasariam mais ou menos isso.`);
  if (cap.basis !== "historico") reasons.push(cap.note);

  return {
    price,
    installments,
    available: pos.available,
    reservedInGoals: reserved,
    freeCash: free,
    freeAfter,
    emergencyTarget,
    emergencyAccumulated,
    emergencyComplete,
    monthlyCapacity: cap.monthly,
    capacityAfterInstallment: capAfter,
    goalsDelayMonths: delay,
    verdict: score >= 2 ? "nao_recomendado" : score === 1 ? "atencao" : "confortavel",
    reasons,
  };
}

// ---------------------------------------------------------------- conquistas
export interface Achievement {
  code: string;
  title: string;
  unlocked: boolean;
  detail: string;
}

export function achievements(data: FinanceData, ref = new Date()): Achievement[] {
  const series = monthlySeries(data, "all", 24, ref);
  const done = data.goals.some((g) => g.status === "done" || goalAccumulated(g, data.contributions) >= Number(g.target_amount));
  const totalGoals = data.goals.reduce((a, g) => a + goalAccumulated(g, data.contributions), 0);
  const positive = series.some((m, i) => i < series.length - 1 && m.income > 0 && m.result > 0);
  let streak = 0, best = 0;
  for (const m of series) {
    streak = m.goalContributions > 0 ? streak + 1 : 0;
    best = Math.max(best, streak);
  }
  const emergency = data.goals.find((g) => g.category === "Reserva de emergência");
  const emergencyDone = !!emergency && goalAccumulated(emergency, data.contributions) >= Number(emergency.target_amount);
  const nw = position(data, "all").netWorth;
  return [
    { code: "first_goal", title: "Primeira meta concluída", unlocked: done, detail: "Concluir qualquer meta." },
    { code: "first_1k", title: "Primeiros R$ 1.000 acumulados", unlocked: totalGoals >= 1000, detail: "Somar R$ 1.000 guardados em metas." },
    { code: "positive_month", title: "Primeiro mês com saldo positivo", unlocked: positive, detail: "Fechar um mês com receitas maiores que despesas." },
    { code: "streak_3", title: "Três meses seguidos de aportes", unlocked: best >= 3, detail: "Aportar em metas por 3 meses consecutivos." },
    { code: "emergency_done", title: "Reserva de emergência concluída", unlocked: emergencyDone, detail: "Completar a meta de reserva de emergência." },
    { code: "nw_10k", title: "Primeiros R$ 10.000 de patrimônio", unlocked: nw >= 10000, detail: "Patrimônio líquido acima de R$ 10.000." },
  ];
}

// ---------------------------------------------------------------- aprendizado de categorias
/** Normaliza um texto para chave de regra: minúsculas, sem acentos, sem números. */
export function normalizeKey(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pct = (n: number | null, digits = 0) => (n == null ? "—" : `${(n * 100).toFixed(digits).replace(".", ",")}%`);
