import { test } from "node:test";
import assert from "node:assert/strict";
import * as f from "../src/lib/finance";
import type { FinanceData, Transaction, Account, Goal } from "../src/lib/types";

const P = "ent-p", B = "ent-b";
const acc = (id: string, type: Account["type"], entity = P, opening = 0): Account =>
  ({ id, entity_id: entity, name: id, type, opening_balance: opening, opening_date: "2026-01-01", credit_limit: null, closing_day: null, due_day: null, archived: false });
let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: `t${n++}`, entity_id: P, kind: "expense", status: "confirmed", amount: 0, occurred_on: "2026-11-10", description: "x",
  category_id: null, account_id: "cc", to_account_id: null, asset_id: null, goal_id: null, payment_method: null, installments: null,
  is_recurring: false, recurrence: null, merchant_key: null, source: "manual", created_at: "", deleted_at: null, ...p });

function data(txs: Transaction[], goals: Goal[] = []): FinanceData {
  return {
    profile: null, entities: [{ id: P, kind: "personal", name: "Pessoal" }, { id: B, kind: "business", name: "MAUV" }],
    accounts: [acc("cc", "checking"), acc("card", "credit_card"), acc("inv", "investment"), acc("mauv", "checking", B)],
    categories: [], transactions: txs, goals, contributions: [], assets: [], liabilities: [], rules: [],
  };
}

test("fatura de cartão não duplica despesa", () => {
  const d = data([
    tx({ kind: "income", amount: 5000 }),
    tx({ kind: "expense", amount: 300, account_id: "card" }),
    tx({ kind: "card_payment", amount: 300, account_id: "cc", to_account_id: "card" }),
  ]);
  const s = f.summarize(d, "all", new Date(2026, 10, 1), new Date(2026, 10, 30));
  assert.equal(s.expense, 300);
  assert.equal(s.income, 5000);
  const pos = f.position(d, "all");
  assert.equal(pos.available, 4700);
  assert.equal(pos.cardDebt, 0);
  assert.equal(pos.netWorth, 4700);
});

test("aporte em investimento não é despesa e mantém patrimônio", () => {
  const d = data([tx({ kind: "income", amount: 2000 }), tx({ kind: "investment", amount: 1000, to_account_id: "inv" })]);
  const s = f.summarize(d, "all", new Date(2026, 10, 1), new Date(2026, 10, 30));
  assert.equal(s.expense, 0);
  assert.equal(s.invested, 1000);
  const pos = f.position(d, "all");
  assert.equal(pos.available, 1000);
  assert.equal(pos.invested, 1000);
  assert.equal(pos.netWorth, 2000);
});

test("pró-labore MAUV -> Pessoal: receita no pessoal, saída na MAUV, neutro no consolidado", () => {
  const d = data([
    tx({ kind: "income", amount: 10000, entity_id: B, account_id: "mauv" }),
    tx({ kind: "transfer", amount: 4000, entity_id: B, account_id: "mauv", to_account_id: "cc" }),
  ]);
  const r = (s: string) => f.summarize(d, s, new Date(2026, 10, 1), new Date(2026, 10, 30));
  assert.equal(r(P).income, 4000);
  assert.equal(r(B).expense, 4000);
  assert.equal(r(B).income, 10000);
  assert.equal(r("all").income, 10000);
  assert.equal(r("all").expense, 0);
});

test("compra no cartão vira dívida até a fatura ser paga", () => {
  const d = data([tx({ kind: "expense", amount: 85, account_id: "card" })]);
  const pos = f.position(d, "all");
  assert.equal(pos.cardDebt, 85);
  assert.equal(pos.netWorth, -85);
});

test("pendentes e excluídas não contam", () => {
  const d = data([tx({ kind: "expense", amount: 50, status: "pending" }), tx({ kind: "expense", amount: 70, deleted_at: "x" })]);
  assert.equal(f.summarize(d, "all", new Date(2026, 10, 1), new Date(2026, 10, 30)).expense, 0);
});

test("simulação e aporte necessário", () => {
  assert.equal(f.simulate({ target: 18000, initial: 4000, monthly: 1000, rateMonthly: 0 }).months, 14);
  assert.equal(f.requiredMonthlyFor(18000, 4000, 12, 0), 1166.67);
  const r = f.requiredMonthlyFor(18000, 4000, 12, 0.008);
  const sim = f.simulate({ target: 18000, initial: 4000, monthly: r, rateMonthly: 0.008 });
  assert.equal(sim.months, 12);
});

test("meta MacBook: 18k, 4k acumulado, 12 meses", () => {
  const ref = new Date(2026, 11, 4);
  const g: Goal = { id: "g1", entity_id: P, name: "MacBook", description: null, category: "Compras e bens", target_amount: 18000, initial_amount: 4000,
    start_date: "2026-12-04", target_date: "2027-12-04", priority: 3, importance: 3, monthly_plan: null, linked_account_id: null, overlaps_goal_id: null,
    image_url: null, status: "active", completed_at: null, created_at: "" };
  const d = data([tx({ kind: "income", amount: 6000, occurred_on: "2026-11-05" }), tx({ kind: "expense", amount: 4000, occurred_on: "2026-11-06" })], [g]);
  const cap = f.capacity(d, "all", ref);
  assert.equal(cap.monthly, 2000);
  const m = f.goalMetrics(g, d, cap, ref);
  assert.equal(m.remaining, 14000);
  assert.equal(m.requiredMonthly, 1166.67);
  assert.equal(m.requiredWeekly, 269.23);
  assert.ok(Math.abs((m.shareOfIncome ?? 0) - 0.1944) < 0.001);
  assert.equal(m.health, "em_dia");
});

test("distribuição nunca passa da capacidade e prioriza reserva", () => {
  const mk = (id: string, cat: string, prio: number, req: number) => ({ goal: { id, name: id, category: cat, priority: prio, status: "active", target_date: "2027-06-01", monthly_plan: null } as unknown as Goal,
    requiredMonthly: req, remaining: req * 6, health: "em_dia" } as unknown as f.GoalMetrics);
  const plan = f.allocate([mk("viagem", "Viagens", 5, 600), mk("reserva", "Reserva de emergência", 1, 800), mk("mac", "Compras e bens", 3, 400)], 900);
  assert.equal(plan.allocations[0].goalId, "reserva");
  assert.equal(plan.allocations[0].allocated, 800);
  assert.equal(plan.allocations[1].allocated, 100);
  assert.equal(plan.allocations[2].allocated, 0);
  assert.equal(plan.shortfall, 900);
});

test("movimentos anteriores à data do saldo inicial não alteram o saldo", () => {
  const d = data([tx({ kind: "expense", amount: 100, occurred_on: "2025-12-20" }), tx({ kind: "expense", amount: 40, occurred_on: "2026-02-01" })]);
  d.accounts[0].opening_balance = 1000;
  assert.equal(f.position(d, "all").available, 960);
});
