"use client";
import Link from "next/link";
import { useState } from "react";
import type { Card, GoalCardData } from "@/lib/cards";
import { brl, pct } from "@/lib/finance";
import { TX_KIND_LABEL } from "@/lib/types";
import { learnRule } from "@/lib/learn";
import { useFinance, notifyChanged } from "./FinanceProvider";
import { CategorySelect, kindsForTx } from "./CategorySelect";
import { CategoryBars, LineSeries } from "./charts";
import { HEALTH_LABEL, Money, Pill, Progress } from "./ui";

const fmtDate = (iso: string | null) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "—");

function TxCard({ card }: { card: Extract<Card, { type: "transaction" }> }) {
  const { sb, data } = useFinance();
  const [state, setState] = useState(card);
  const [editing, setEditing] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const sign = state.kind === "income" ? "+" : state.kind === "expense" ? "−" : "";
  const tone = state.kind === "income" ? "text-pos" : state.kind === "expense" ? "text-ink" : "text-ink-2";

  async function confirm() {
    setBusy(true);
    const { error } = await sb.from("transactions").update({ status: "confirmed" }).eq("id", state.id);
    if (!error) { setState({ ...state, status: "confirmed" }); notifyChanged(); } else setNote(error.message);
    setBusy(false);
  }
  async function remove() {
    if (!window.confirm("Excluir esta movimentação?")) return;
    setBusy(true);
    const { error } = await sb.from("transactions").update({ deleted_at: new Date().toISOString() }).eq("id", state.id);
    if (!error) { setDeleted(true); notifyChanged(); } else setNote(error.message);
    setBusy(false);
  }
  async function changeCategory(id: string | null) {
    if (!id || !data) return;
    setBusy(true);
    const { data: row, error } = await sb.from("transactions").update({ category_id: id }).eq("id", state.id).select("merchant_key, description, entity_id").single();
    if (error) { setNote(error.message); setBusy(false); return; }
    await learnRule(sb, row.merchant_key || row.description, id, row.entity_id);
    const c = data.categories.find((x) => x.id === id);
    const p = c?.parent_id ? data.categories.find((x) => x.id === c.parent_id) : null;
    setState({ ...state, categoryId: id, categoryLabel: p ? `${p.name} › ${c!.name}` : c?.name ?? null });
    setNote("Categoria corrigida. Vou usar essa preferência nas próximas vezes.");
    setEditing(false);
    setBusy(false);
    notifyChanged();
  }

  if (deleted) return <div className="panel px-4 py-3 text-sm text-ink-3 line-through">{state.description} · {brl(state.amount)} (excluída)</div>;

  return (
    <div className={`panel px-4 py-3 ${state.status === "pending" ? "border-dashed border-warn" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[13px] font-medium truncate">{state.description}</span>
            <Pill className="bg-paper-2 text-ink-2">{TX_KIND_LABEL[state.kind]}</Pill>
            {state.status === "pending" && <Pill className="bg-[#f6ead2] text-warn">Aguardando confirmação</Pill>}
          </div>
          <div className="text-xs text-ink-3 mt-1">
            {state.categoryLabel ?? "Sem categoria"} · {state.account}{state.toAccount ? ` → ${state.toAccount}` : ""} · {fmtDate(state.date)} · {state.entity}
          </div>
        </div>
        <div className={`num text-lg whitespace-nowrap ${tone}`}>{sign}{brl(state.amount)}</div>
      </div>
      {editing && data && (
        <div className="mt-3">
          <CategorySelect categories={data.categories} kinds={kindsForTx(state.kind)} value={state.categoryId} onChange={changeCategory} />
        </div>
      )}
      {note && <div className="text-xs text-accent mt-2">{note}</div>}
      <div className="flex gap-2 mt-3">
        {state.status === "pending" && <button className="btn btn-primary !py-1 !px-3 text-xs" onClick={confirm} disabled={busy}>Confirmar</button>}
        <button className="btn btn-ghost !py-1 !px-3 text-xs" onClick={() => setEditing(!editing)} disabled={busy}>Corrigir categoria</button>
        <Link href={`/movimentacoes?edit=${state.id}`} className="btn btn-ghost !py-1 !px-3 text-xs">Editar</Link>
        <button className="btn btn-ghost !py-1 !px-3 text-xs text-neg" onClick={remove} disabled={busy}>Excluir</button>
      </div>
    </div>
  );
}

export function GoalMini({ g }: { g: GoalCardData }) {
  const h = HEALTH_LABEL[g.health] ?? HEALTH_LABEL.em_dia;
  return (
    <Link href={`/metas/${g.id}`} className="panel px-4 py-3 block hover:border-ink-3 transition">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium">{g.name}</span>
        <Pill className={h.cls}>{h.label}</Pill>
      </div>
      <div className="flex items-baseline justify-between mt-2">
        <span className="num text-lg">{brl(g.accumulated)}</span>
        <span className="text-xs text-ink-3 num">de {brl(g.target)}</span>
      </div>
      <div className="mt-2"><Progress value={g.progress} tone={g.health === "atrasada" ? "warn" : g.health === "concluida" ? "gold" : "accent"} /></div>
      <div className="flex justify-between text-xs text-ink-3 mt-2">
        <span>{pct(g.progress)} · faltam {brl(g.remaining)}</span>
        <span>{g.requiredMonthly != null ? `${brl(g.requiredMonthly)}/mês até ${fmtDate(g.targetDate)}` : g.etaAtPace ? `no ritmo atual: ${fmtDate(g.etaAtPace)}` : "sem prazo"}</span>
      </div>
    </Link>
  );
}

function SummaryCard({ card }: { card: Extract<Card, { type: "summary" }> }) {
  const p = card.period, prev = card.previous;
  const delta = prev.expense ? (p.expense - prev.expense) / prev.expense : null;
  return (
    <div className="panel p-4">
      <div className="eyebrow">{card.scope} · {fmtDate(p.start)} a {fmtDate(p.end)}</div>
      <div className="grid grid-cols-3 gap-3 mt-3">
        <div><div className="text-xs text-ink-3">Receitas</div><Money value={p.income} className="text-pos" /></div>
        <div><div className="text-xs text-ink-3">Despesas</div><Money value={p.expense} /></div>
        <div><div className="text-xs text-ink-3">Resultado</div><Money value={p.result} className={p.result >= 0 ? "text-pos" : "text-neg"} /></div>
      </div>
      {delta != null && <div className="text-xs text-ink-3 mt-2">Despesas {delta >= 0 ? "+" : ""}{pct(delta)} vs. período anterior ({brl(prev.expense)})</div>}
      {p.expensesByCategory.length > 0 && <div className="mt-4"><CategoryBars items={p.expensesByCategory} max={6} /></div>}
      <div className="grid grid-cols-3 gap-3 mt-4 pt-3 border-t border-line text-xs">
        <div><div className="text-ink-3">Saldo disponível</div><Money value={card.position.available} /></div>
        <div><div className="text-ink-3">Livre (fora das metas)</div><Money value={card.free} className={card.free < 0 ? "text-neg" : ""} /></div>
        <div><div className="text-ink-3">Patrimônio líquido</div><Money value={card.position.netWorth} /></div>
      </div>
    </div>
  );
}

function SimulationCard({ card }: { card: Extract<Card, { type: "simulation" }> }) {
  const maxLen = Math.max(...card.scenarios.map((s) => s.series.length));
  const rows: Record<string, number>[] = [];
  for (let i = 0; i < maxLen; i++) {
    const row: Record<string, number> = { month: card.scenarios[0].series[i]?.month ?? i };
    card.scenarios.forEach((s) => { if (s.series[i]) row[s.label] = s.series[i].balance; });
    rows.push(row);
  }
  const colors = ["#a8873a", "#1f4d3a", "#5b7c99"];
  return (
    <div className="panel p-4">
      <div className="eyebrow">Simulação · alvo {brl(card.input.target)} · aporte {brl(card.input.monthly)}/mês</div>
      <div className="grid grid-cols-3 gap-2 mt-3">
        {card.scenarios.map((s) => (
          <div key={s.label} className="rounded-xl bg-paper-2/60 p-3">
            <div className="text-xs text-ink-3">{s.label}</div>
            <div className="num text-lg">{s.months == null ? "> 50 anos" : `${s.months} meses`}</div>
          </div>
        ))}
      </div>
      <div className="mt-3"><LineSeries data={rows} keys={card.scenarios.map((s, i) => ({ key: s.label, name: s.label, color: colors[i % 3] }))} height={170} /></div>
      {card.required && <div className="text-xs text-ink-2 mt-2">Para chegar em {card.months} meses: {brl(card.required.sem_rendimento)}/mês sem rendimento, ou {brl(card.required.realista)}/mês no cenário realista.</div>}
      <ul className="text-[11px] text-ink-3 mt-2 space-y-0.5">{card.scenarios.map((s) => <li key={s.label}><b>{s.label}:</b> {s.assumptions}</li>)}</ul>
    </div>
  );
}

function AllocationCard({ card }: { card: Extract<Card, { type: "allocation" }> }) {
  const { plan } = card;
  return (
    <div className="panel p-4">
      <div className="eyebrow">Distribuição da capacidade mensal · {brl(plan.capacity)}</div>
      <div className="mt-3 space-y-2">
        {plan.allocations.map((a) => (
          <div key={a.goalId}>
            <div className="flex justify-between text-[13px]"><span>{a.name}</span><span className="num">{brl(a.allocated)} <span className="text-ink-3">/ {brl(a.required)}</span></span></div>
            <Progress value={a.required ? a.allocated / a.required : 1} tone={a.gap > 0 ? "warn" : "accent"} />
          </div>
        ))}
      </div>
      <div className={`text-xs mt-3 ${plan.shortfall > 0 ? "text-warn" : "text-ink-2"}`}>{plan.note}</div>
      <div className="text-[11px] text-ink-3 mt-1">{card.basis}</div>
    </div>
  );
}

function AffordCard({ card }: { card: Extract<Card, { type: "affordability" }> }) {
  const r = card.result;
  const v = { confortavel: ["Cabe com folga", "bg-accent-soft text-accent"], atencao: ["Possível, com atenção", "bg-[#f6ead2] text-warn"], nao_recomendado: ["Não recomendado agora", "bg-[#f4e4dc] text-neg"] }[r.verdict];
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between">
        <div className="eyebrow">{card.description} · {brl(r.price)}{r.installments > 1 ? ` em ${r.installments}x` : " à vista"}</div>
        <Pill className={v[1]}>{v[0]}</Pill>
      </div>
      <div className="grid grid-cols-3 gap-3 mt-3 text-xs">
        <div><div className="text-ink-3">Livre hoje</div><Money value={r.freeCash} /></div>
        <div><div className="text-ink-3">Livre depois</div><Money value={r.freeAfter} className={r.freeAfter < 0 ? "text-neg" : ""} /></div>
        <div><div className="text-ink-3">Capacidade/mês</div><Money value={r.monthlyCapacity} /></div>
      </div>
      <div className="mt-3">
        <div className="flex justify-between text-xs text-ink-3"><span>Reserva de emergência</span><span className="num">{brl(r.emergencyAccumulated)} / {brl(r.emergencyTarget)}</span></div>
        <Progress value={r.emergencyTarget ? r.emergencyAccumulated / r.emergencyTarget : 0} tone="gold" />
      </div>
      <ul className="text-xs text-ink-2 mt-3 space-y-1 list-disc pl-4">{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

export function ChatCard({ card }: { card: Card }) {
  switch (card.type) {
    case "transaction": return <TxCard card={card} />;
    case "summary": return <SummaryCard card={card} />;
    case "goals":
      return (
        <div className="space-y-2">
          {card.overview && (
            <div className="text-xs text-ink-3 px-1">
              Total acumulado {brl(card.overview.totalAccumulated)} de {brl(card.overview.totalTarget)} · faltam {brl(card.overview.totalRemaining)}
              {card.overview.overlapsNote && <div className="text-warn mt-1">{card.overview.overlapsNote}</div>}
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-2">{card.metrics.map((g) => <GoalMini key={g.id} g={g} />)}</div>
        </div>
      );
    case "simulation": return <SimulationCard card={card} />;
    case "allocation": return <AllocationCard card={card} />;
    case "affordability": return <AffordCard card={card} />;
  }
}
