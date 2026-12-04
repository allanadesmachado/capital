"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useFinance, notifyChanged } from "@/components/FinanceProvider";
import { GoalForm } from "@/components/GoalForm";
import { LineSeries } from "@/components/charts";
import { HEALTH_LABEL, Loading, Modal, Money, Pill, Progress, Stat } from "@/components/ui";
import * as f from "@/lib/finance";

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const fmtDate = (iso: string | null) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "—");

function Simulator({ target, initial, monthly, months }: { target: number; initial: number; monthly: number; months: number | null }) {
  const [t, setT] = useState(target);
  const [ini, setIni] = useState(initial);
  const [m, setM] = useState(Math.max(50, Math.round(monthly || target / 24)));
  const [deadline, setDeadline] = useState(months ?? 12);
  const [rates, setRates] = useState({ conservador: 0.5, realista: 0.8, otimista: 0.9 });

  const sc = useMemo(() => f.scenarios({ target: t, initial: ini, monthly: m }, {
    conservador: { rateMonthly: rates.conservador / 100, contributionFactor: 0.85 },
    realista: { rateMonthly: rates.realista / 100, contributionFactor: 1 },
    otimista: { rateMonthly: rates.otimista / 100, contributionFactor: 1.1 },
  }), [t, ini, m, rates]);
  const noYield = f.simulate({ target: t, initial: ini, monthly: m, rateMonthly: 0 });
  const need0 = f.requiredMonthlyFor(t, ini, deadline, 0);
  const needR = f.requiredMonthlyFor(t, ini, deadline, rates.realista / 100);

  const len = Math.min(240, Math.max(...sc.map((s) => s.result.series.length), noYield.series.length));
  const rows = Array.from({ length: len }, (_, i) => ({
    month: i,
    "Sem rendimento": noYield.series[i]?.balance,
    Conservador: sc[0].result.series[i]?.balance,
    Realista: sc[1].result.series[i]?.balance,
    Otimista: sc[2].result.series[i]?.balance,
    Alvo: t,
  }));

  const slider = (label: string, value: number, set: (n: number) => void, min: number, max: number, step: number, show: string) => (
    <label className="block">
      <div className="flex justify-between text-xs"><span className="text-ink-2">{label}</span><span className="num">{show}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
    </label>
  );

  return (
    <div className="panel p-5">
      <div className="eyebrow">Simulador</div>
      <div className="grid md:grid-cols-[280px_1fr] gap-6 mt-4">
        <div className="space-y-4">
          {slider("Valor da meta", t, setT, 500, Math.max(target * 3, 10000), 100, f.brl(t))}
          {slider("Valor inicial", ini, setIni, 0, t, 50, f.brl(ini))}
          {slider("Aporte mensal", m, setM, 0, Math.max(target / 2, 2000), 10, f.brl(m))}
          {slider("Prazo desejado", deadline, setDeadline, 1, 120, 1, `${deadline} meses`)}
          <div className="pt-2 border-t border-line">
            <div className="text-xs text-ink-2 mb-2">Rendimento mensal por cenário (%)</div>
            <div className="grid grid-cols-3 gap-2">
              {(["conservador", "realista", "otimista"] as const).map((k) => (
                <label key={k} className="field capitalize">{k}
                  <input className="input !py-1 num" type="number" step="0.05" min="0" max="5" value={rates[k]} onChange={(e) => setRates({ ...rates, [k]: Number(e.target.value) })} />
                </label>
              ))}
            </div>
          </div>
        </div>
        <div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <div className="rounded-xl bg-paper-2/60 p-3"><div className="text-xs text-ink-3">Sem rendimento</div><div className="num text-lg">{noYield.months == null ? "—" : `${noYield.months} meses`}</div></div>
            {sc.map((s) => (
              <div key={s.key} className={`rounded-xl p-3 ${s.key === "realista" ? "bg-accent-soft" : "bg-paper-2/60"}`}>
                <div className="text-xs text-ink-3">{s.label}</div>
                <div className="num text-lg">{s.result.months == null ? "> 50 anos" : `${s.result.months} meses`}</div>
              </div>
            ))}
          </div>
          <div className="mt-3">
            <LineSeries data={rows} height={230} keys={[
              { key: "Sem rendimento", name: "Sem rendimento", color: "#8a8a90", dashed: true },
              { key: "Conservador", name: "Conservador", color: "#a8873a" },
              { key: "Realista", name: "Realista", color: "#1f4d3a" },
              { key: "Otimista", name: "Otimista", color: "#5b7c99" },
              { key: "Alvo", name: "Alvo", color: "#e4e0d6", dashed: true },
            ]} />
          </div>
          <p className="text-sm mt-3">Para chegar em <b>{deadline} meses</b>: <span className="num">{f.brl(need0)}</span>/mês sem rendimento, ou <span className="num">{f.brl(needR)}</span>/mês no cenário realista.</p>
          <ul className="text-[11px] text-ink-3 mt-2 space-y-0.5">
            {sc.map((s) => <li key={s.key}><b>{s.label}:</b> {s.assumptions}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}

export default function GoalDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, sb } = useFinance();
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(f.toISO(new Date()));
  const [fromAcc, setFromAcc] = useState("");
  const [toAcc, setToAcc] = useState("");
  const [withdraw, setWithdraw] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const goal = data?.goals.find((g) => g.id === id);
  const calc = useMemo(() => {
    if (!data || !goal) return null;
    const cap = f.capacity(data, goal.entity_id);
    const m = f.goalMetrics(goal, data, cap);
    const ov = f.goalsOverview(data, goal.entity_id);
    const plan = f.allocate(ov.metrics, cap.monthly);
    const alloc = plan.allocations.find((a) => a.goalId === goal.id);
    return { cap, m, plan, alloc };
  }, [data, goal]);

  if (!data) return <Loading />;
  if (!goal || !calc) return <div className="p-8">Meta não encontrada. <Link href="/metas" className="underline">Voltar</Link></div>;
  const { m, cap, alloc } = calc;
  const h = HEALTH_LABEL[m.health];
  const contribs = data.contributions.filter((c) => c.goal_id === goal.id).slice().reverse();
  const accs = data.accounts.filter((a) => !a.archived && a.type !== "credit_card");

  async function addContribution(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const v = num(amount);
    if (!(v > 0)) return setErr("Informe um valor.");
    let txId: string | null = null;
    if (!withdraw && fromAcc && toAcc && fromAcc !== toAcc) {
      const dest = data!.accounts.find((a) => a.id === toAcc);
      const r = await sb.from("transactions").insert({
        entity_id: goal!.entity_id, kind: dest?.type === "investment" ? "investment" : "transfer", amount: v, occurred_on: date,
        description: `Aporte: ${goal!.name}`, account_id: fromAcc, to_account_id: toAcc, goal_id: goal!.id, source: "manual",
      }).select("id").single();
      if (r.error) return setErr(r.error.message);
      txId = r.data.id;
    }
    const { error } = await sb.from("goal_contributions").insert({ goal_id: goal!.id, amount: withdraw ? -v : v, occurred_on: date, transaction_id: txId });
    if (error) return setErr(error.message);
    setAmount("");
    notifyChanged();
  }

  async function removeContribution(cid: string) {
    if (!window.confirm("Remover este aporte? A movimentação entre contas vinculada, se houver, continua registrada.")) return;
    await sb.from("goal_contributions").delete().eq("id", cid);
    notifyChanged();
  }

  async function setStatus(status: "active" | "paused" | "done") {
    await sb.from("goals").update({ status, completed_at: status === "done" ? new Date().toISOString() : null }).eq("id", goal!.id);
    notifyChanged();
  }

  async function removeGoal() {
    if (!window.confirm("Excluir esta meta e o histórico de aportes? As movimentações entre contas não são apagadas.")) return;
    await sb.from("goals").delete().eq("id", goal!.id);
    notifyChanged();
    router.replace("/metas");
  }

  const feasible = m.requiredMonthly == null ? null : alloc ? alloc.gap <= 0.01 : m.requiredMonthly <= cap.monthly;

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-8">
      <Link href="/metas" className="text-xs text-ink-3 hover:text-ink">← Metas financeiras</Link>
      <div className="flex flex-wrap items-end justify-between gap-4 mt-3 mb-6">
        <div>
          <div className="flex items-center gap-2"><span className="eyebrow">{goal.category}</span><Pill className={h.cls}>{h.label}</Pill></div>
          <h1 className="display text-4xl md:text-5xl mt-1">{goal.name}</h1>
          {goal.description && <p className="text-sm text-ink-2 mt-1">{goal.description}</p>}
        </div>
        <div className="flex gap-2">
          <button className="btn btn-ghost" onClick={() => setEditing(true)}>Editar</button>
          {goal.status !== "paused" ? <button className="btn btn-ghost" onClick={() => setStatus("paused")}>Pausar</button> : <button className="btn btn-ghost" onClick={() => setStatus("active")}>Retomar</button>}
          {goal.status !== "done" && <button className="btn btn-ghost" onClick={() => setStatus("done")}>Concluir</button>}
        </div>
      </div>

      <div className="panel p-5">
        <div className="flex items-baseline justify-between">
          <Money value={m.accumulated} className="text-3xl" />
          <span className="text-sm text-ink-3 num">de {f.brl(goal.target_amount)} · {f.pct(m.progress)}</span>
        </div>
        <div className="mt-3"><Progress value={m.progress} tone={m.health === "atrasada" ? "warn" : m.health === "concluida" ? "gold" : "accent"} /></div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
        <Stat label="Falta acumular" value={<Money value={m.remaining} />} hint={goal.target_date ? `Prazo: ${fmtDate(goal.target_date)} (${m.monthsLeft} meses)` : "Sem prazo definido"} />
        <Stat label="Guardar por mês" value={m.requiredMonthly != null ? <Money value={m.requiredMonthly} /> : "—"} hint={m.requiredWeekly != null ? `${f.brl(m.requiredWeekly)} por semana` : "Defina um prazo para calcular"} />
        <Stat label="% da renda" value={f.pct(m.shareOfIncome, 1)} hint={`Renda média: ${f.brl(cap.avgIncome)}`} />
        <Stat label="Compatível com a capacidade?" value={feasible == null ? "—" : feasible ? "Sim" : "Não"} tone={feasible == null ? undefined : feasible ? "pos" : "warn"}
          hint={alloc ? `Recebe ${f.brl(alloc.allocated)} de ${f.brl(alloc.required)} na distribuição atual` : `Capacidade: ${f.brl(cap.monthly)}/mês`} />
      </div>

      <div className="panel p-5 mt-3 text-sm space-y-1.5">
        <div className="eyebrow mb-2">Leitura do CAPITAL</div>
        {m.paceBasis !== "nenhum" ? (
          <p>Você está guardando cerca de <b className="num">{f.brl(m.pace)}</b> por mês ({m.paceBasis === "planejado" ? "valor planejado" : "média dos últimos meses"}). Nesse ritmo, conclui em <b>{m.monthsAtPace} meses</b> ({fmtDate(m.etaAtPace)}).</p>
        ) : <p>Ainda não há aportes recentes nem valor mensal planejado para estimar o ritmo.</p>}
        {m.health === "atrasada" && m.requiredMonthly != null && <p className="text-warn">A meta está {f.brl(m.behindBy)} abaixo do esperado. Para manter a data, o aporte precisa ser {f.brl(m.requiredMonthly)} por mês{m.pace ? `, ${f.brl(Math.max(0, m.requiredMonthly - m.pace))} a mais que o ritmo atual` : ""}.</p>}
        {feasible === false && <p className="text-warn">Com a capacidade atual e as metas mais prioritárias, esta meta recebe menos do que precisa. Alternativas: estender o prazo, reduzir o valor ou rever prioridades.</p>}
        {m.pace > 0 && m.remaining > 0 && (() => {
          const faster = Math.ceil(m.remaining / (m.pace + 200));
          return m.monthsAtPace != null && faster < m.monthsAtPace ? <p>Com mais R$ 200 por mês, anteciparia em cerca de {m.monthsAtPace - faster} {m.monthsAtPace - faster === 1 ? "mês" : "meses"}.</p> : null;
        })()}
        <p className="text-xs text-ink-3">{cap.note}</p>
      </div>

      <div className="mt-3">
        <Simulator target={goal.target_amount} initial={m.accumulated} monthly={m.pace || m.requiredMonthly || 0} months={m.monthsLeft ? Math.ceil(m.monthsLeft) : null} />
      </div>

      <div className="grid lg:grid-cols-2 gap-3 mt-3">
        <form onSubmit={addContribution} className="panel p-5 space-y-3">
          <div className="eyebrow">Registrar aporte</div>
          <div className="flex gap-2 text-xs">
            <button type="button" onClick={() => setWithdraw(false)} className={`rounded-full px-3 py-1 border ${!withdraw ? "bg-ink text-paper border-ink" : "border-line"}`}>Aporte</button>
            <button type="button" onClick={() => setWithdraw(true)} className={`rounded-full px-3 py-1 border ${withdraw ? "bg-ink text-paper border-ink" : "border-line"}`}>Resgate</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="field">Valor (R$)<input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="field">Data<input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          </div>
          {!withdraw && (
            <>
              <p className="text-xs text-ink-3">Se o dinheiro mudou de conta (ex.: corrente → investimentos), informe as contas e o CAPITAL registra a movimentação. Se ele ficou na mesma conta, deixe em branco: o aporte só reserva o valor para a meta.</p>
              <div className="grid grid-cols-2 gap-3">
                <label className="field">De<select className="input" value={fromAcc} onChange={(e) => setFromAcc(e.target.value)}><option value="">—</option>{accs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
                <label className="field">Para<select className="input" value={toAcc} onChange={(e) => setToAcc(e.target.value)}><option value="">—</option>{accs.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
              </div>
            </>
          )}
          {err && <p className="text-sm text-neg">{err}</p>}
          <button className="btn btn-primary">Salvar</button>
        </form>
        <div className="panel p-5">
          <div className="eyebrow">Histórico de aportes</div>
          <div className="mt-3 divide-y divide-line">
            {Number(goal.initial_amount) > 0 && <div className="flex justify-between py-2 text-sm"><span className="text-ink-2">Valor inicial · {fmtDate(goal.start_date)}</span><Money value={goal.initial_amount} /></div>}
            {contribs.map((c) => (
              <div key={c.id} className="flex justify-between items-center py-2 text-sm group">
                <span className="text-ink-2">{fmtDate(c.occurred_on)}{c.note ? ` · ${c.note}` : ""}{c.transaction_id ? " · com movimentação" : ""}</span>
                <span className="flex items-center gap-3"><Money value={c.amount} signed className={c.amount < 0 ? "text-neg" : "text-pos"} /><button onClick={() => removeContribution(c.id)} className="text-ink-3 opacity-0 group-hover:opacity-100 text-xs">remover</button></span>
              </div>
            ))}
            {!contribs.length && Number(goal.initial_amount) === 0 && <p className="text-sm text-ink-3 py-2">Nenhum aporte ainda.</p>}
          </div>
        </div>
      </div>

      <button onClick={removeGoal} className="text-xs text-neg mt-8">Excluir meta</button>

      <Modal open={editing} onClose={() => setEditing(false)} title="Editar meta">
        <GoalForm data={data} goal={goal} onDone={() => setEditing(false)} />
      </Modal>
    </div>
  );
}
