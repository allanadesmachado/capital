"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useFinance } from "@/components/FinanceProvider";
import { ScopeSwitch } from "@/components/Shell";
import { GoalForm } from "@/components/GoalForm";
import { Empty, HEALTH_LABEL, Loading, Modal, Money, PageHeader, Pill, Progress, Stat } from "@/components/ui";
import * as f from "@/lib/finance";

const fmtDate = (iso: string | null) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "numeric" }) : "sem prazo");

export default function GoalsPage() {
  const { data, scope } = useFinance();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<"active" | "all">("active");

  const calc = useMemo(() => {
    if (!data) return null;
    const ov = f.goalsOverview(data, scope);
    const cap = f.capacity(data, scope);
    const plan = f.allocate(ov.metrics, cap.monthly);
    return { ov, cap, plan, ach: f.achievements(data) };
  }, [data, scope]);

  if (!data || !calc) return <Loading />;
  const { ov, cap, plan, ach } = calc;
  const shown = ov.metrics.filter((m) => filter === "all" || m.goal.status === "active").sort((a, b) => b.goal.priority - a.goal.priority);

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow="Planejamento de conquistas" title="Metas financeiras">
        <ScopeSwitch />
        <button className="btn btn-primary" onClick={() => setCreating(true)}>+ Nova meta</button>
      </PageHeader>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat label="Destinado às metas" value={<Money value={ov.totalTarget} />} />
        <Stat label="Já acumulado" value={<Money value={ov.totalAccumulated} />} hint={ov.totalTarget ? `${f.pct(ov.totalAccumulated / ov.totalTarget)} do total` : undefined} />
        <Stat label="Ainda falta" value={<Money value={ov.totalRemaining} />} />
        <Stat label="Aportes no mês" value={<Money value={ov.contributedThisMonth} />} />
        <Stat label="Concluídas" value={ov.completed} hint={ov.next[0] ? `Próxima: ${ov.next[0].goal.name}` : undefined} />
      </div>
      {ov.overlapsNote && <p className="text-xs text-warn mt-2">{ov.overlapsNote}</p>}

      {/* Distribuição pela capacidade real */}
      <div className="panel p-5 mt-3">
        <div className="flex flex-wrap justify-between gap-2 items-baseline">
          <div>
            <div className="eyebrow">Distribuição recomendada dos aportes</div>
            <div className="text-sm mt-1">Capacidade mensal: <span className="num font-medium">{f.brl(cap.monthly)}</span> · metas pedem <span className="num font-medium">{f.brl(plan.totalRequired)}</span></div>
          </div>
          <span className="text-xs text-ink-3 max-w-md">{cap.note}</span>
        </div>
        {plan.allocations.length ? (
          <div className="grid md:grid-cols-2 gap-x-8 gap-y-3 mt-4">
            {plan.allocations.map((a) => (
              <div key={a.goalId}>
                <div className="flex justify-between text-[13px]"><span>{a.name}</span><span className="num">{f.brl(a.allocated)} <span className="text-ink-3">/ {f.brl(a.required)}</span></span></div>
                <div className="mt-1"><Progress value={a.required ? a.allocated / a.required : 1} tone={a.gap > 0 ? "warn" : "accent"} /></div>
                <div className="text-[11px] text-ink-3 mt-1">{a.reason}</div>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-ink-3 mt-3">Crie metas ativas para ver a distribuição.</p>}
        {plan.allocations.length > 0 && <p className={`text-sm mt-4 ${plan.shortfall > 0 ? "text-warn" : "text-ink-2"}`}>{plan.note}</p>}
      </div>

      <div className="flex items-center justify-between mt-8 mb-3">
        <h2 className="display text-2xl">Seus objetivos</h2>
        <div className="inline-flex rounded-full border border-line bg-card p-0.5 text-[13px]">
          <button onClick={() => setFilter("active")} className={`px-3 py-1 rounded-full ${filter === "active" ? "bg-ink text-paper" : "text-ink-2"}`}>Ativas</button>
          <button onClick={() => setFilter("all")} className={`px-3 py-1 rounded-full ${filter === "all" ? "bg-ink text-paper" : "text-ink-2"}`}>Todas</button>
        </div>
      </div>

      {shown.length === 0 ? (
        <Empty title="Transforme objetivos em planos">Crie uma meta aqui ou diga no assistente: &quot;Quero juntar R$ 10 mil até dezembro&quot;.</Empty>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {shown.map((m) => {
            const h = HEALTH_LABEL[m.health];
            return (
              <Link key={m.goal.id} href={`/metas/${m.goal.id}`} className="panel overflow-hidden hover:border-ink-3 transition group">
                {m.goal.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.goal.image_url} alt="" className="h-28 w-full object-cover opacity-90 group-hover:opacity-100 transition" />
                )}
                <div className="p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="eyebrow">{m.goal.category}</div>
                      <div className="display text-2xl mt-1 leading-tight">{m.goal.name}</div>
                    </div>
                    <Pill className={h.cls}>{h.label}</Pill>
                  </div>
                  <div className="flex items-baseline justify-between mt-4">
                    <Money value={m.accumulated} className="text-2xl" />
                    <span className="text-xs text-ink-3 num">de {f.brl(m.goal.target_amount)}</span>
                  </div>
                  <div className="mt-2"><Progress value={m.progress} tone={m.health === "atrasada" ? "warn" : m.health === "concluida" ? "gold" : "accent"} /></div>
                  <div className="grid grid-cols-2 gap-2 mt-4 text-xs">
                    <div><div className="text-ink-3">Falta</div><div className="num">{f.brl(m.remaining)}</div></div>
                    <div><div className="text-ink-3">Prazo</div><div>{fmtDate(m.goal.target_date)}</div></div>
                    <div><div className="text-ink-3">Aporte necessário</div><div className="num">{m.requiredMonthly != null ? `${f.brl(m.requiredMonthly)}/mês` : "—"}</div></div>
                    <div><div className="text-ink-3">Prioridade</div><div>{"●".repeat(m.goal.priority)}<span className="text-line">{"●".repeat(5 - m.goal.priority)}</span></div></div>
                  </div>
                  {m.health === "atrasada" && m.behindBy > 0 && <div className="text-xs text-warn mt-3">{f.brl(m.behindBy)} abaixo do esperado para hoje.</div>}
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <div className="mt-10">
        <h2 className="display text-2xl mb-3">Conquistas</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
          {ach.map((a) => (
            <div key={a.code} className={`panel p-3 text-center ${a.unlocked ? "" : "opacity-45"}`} title={a.detail}>
              <div className={`mx-auto h-8 w-8 rounded-full grid place-items-center ${a.unlocked ? "bg-gold/15 text-gold" : "bg-paper-2 text-ink-3"}`}>{a.unlocked ? "★" : "○"}</div>
              <div className="text-[12px] mt-2 leading-snug">{a.title}</div>
            </div>
          ))}
        </div>
        <p className="text-xs text-ink-3 mt-2">Discretas de propósito: consistência importa mais que velocidade, e qualidade de vida também conta.</p>
      </div>

      <Modal open={creating} onClose={() => setCreating(false)} title="Nova meta">
        <GoalForm data={data} onDone={() => setCreating(false)} />
      </Modal>
    </div>
  );
}
