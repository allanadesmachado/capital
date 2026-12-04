"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useFinance } from "@/components/FinanceProvider";
import { ScopeSwitch } from "@/components/Shell";
import { AreaSeries, CategoryBars, Donut, IncomeExpenseChart, LineSeries, PALETTE } from "@/components/charts";
import { Empty, Loading, Money, PageHeader, Progress, Stat } from "@/components/ui";
import * as f from "@/lib/finance";

const PERIODS: { key: f.PeriodKey; label: string }[] = [
  { key: "day", label: "Dia" }, { key: "week", label: "Semana" }, { key: "month", label: "Mês" }, { key: "quarter", label: "Trimestre" }, { key: "year", label: "Ano" },
];

export default function Overview() {
  const { data, scope } = useFinance();
  const [period, setPeriod] = useState<f.PeriodKey>("month");

  const calc = useMemo(() => {
    if (!data) return null;
    const range = f.periodRange(period);
    const prev = f.previousRange(period);
    const cur = f.summarize(data, scope, range.start, range.end);
    const before = f.summarize(data, scope, prev.start, prev.end);
    const pos = f.position(data, scope);
    const reserved = f.reservedInGoals(data, scope);
    const series = f.monthlySeries(data, scope, 12);
    const goals = f.goalsOverview(data, scope);
    const emergency = goals.metrics.find((m) => m.goal.category === "Reserva de emergência");
    const cap = f.capacity(data, scope);
    // comparação por categoria: atual x anterior
    const names = new Set([...cur.expensesByCategory.slice(0, 6).map((c) => c.name)]);
    const compare = [...names].map((n) => ({
      name: n,
      atual: cur.expensesByCategory.find((c) => c.name === n)?.total ?? 0,
      anterior: before.expensesByCategory.find((c) => c.name === n)?.total ?? 0,
    }));
    const dist = [
      { name: "Contas (disponível)", value: Math.max(0, pos.available) },
      { name: "Investimentos", value: Math.max(0, pos.invested) },
      { name: "Bens", value: pos.otherAssets },
    ].filter((x) => x.value > 0);
    return { range, cur, before, pos, reserved, series, goals, emergency, cap, compare, dist };
  }, [data, scope, period]);

  if (!data || !calc) return <Loading />;
  const { cur, before, pos, reserved, series, goals, emergency, cap, compare, dist } = calc;
  const hasData = data.transactions.length > 0 || pos.netWorth !== 0;
  const delta = (a: number, b: number) => (b ? `${a >= b ? "+" : ""}${f.pct((a - b) / Math.abs(b))} vs. anterior` : "sem período anterior");

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow={`${f.toISO(calc.range.start).split("-").reverse().join("/")} — ${f.toISO(calc.range.end).split("-").reverse().join("/")}`} title="Visão geral">
        <ScopeSwitch />
        <div className="inline-flex rounded-full border border-line bg-card p-0.5 text-[13px]">
          {PERIODS.map((p) => <button key={p.key} onClick={() => setPeriod(p.key)} className={`px-3 py-1 rounded-full ${period === p.key ? "bg-ink text-paper" : "text-ink-2"}`}>{p.label}</button>)}
        </div>
      </PageHeader>

      {!hasData && <div className="mb-6"><Empty title="Seu painel começa com o primeiro registro">Informe os saldos atuais das suas contas em Configurações e registre movimentações pelo assistente. Tudo aqui é calculado só com o que você registrar.</Empty></div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Saldo disponível" value={<Money value={pos.available} />} hint={<>Livre fora das metas: <Money value={pos.available - reserved} /></>} />
        <Stat label="Receitas" value={<Money value={cur.income} />} hint={delta(cur.income, before.income)} />
        <Stat label="Despesas" value={<Money value={cur.expense} />} hint={delta(cur.expense, before.expense)} />
        <Stat label="Resultado" value={<Money value={cur.result} signed />} tone={cur.result >= 0 ? "pos" : "neg"} hint={`Taxa de poupança: ${f.pct(cur.savingsRate)}`} />
        <Stat label="Patrimônio líquido" value={<Money value={pos.netWorth} />} hint="Contas + investimentos + bens − dívidas" />
        <Stat label="Total investido" value={<Money value={pos.invested} />} hint={`Aportes no período: ${f.brl(cur.invested)}`} />
        <Stat label="Reserva de emergência" value={emergency ? <Money value={emergency.accumulated} /> : "—"} hint={emergency ? `${f.pct(emergency.progress)} de ${f.brl(emergency.goal.target_amount)}` : <Link href="/metas" className="underline">Criar meta de reserva</Link>} />
        <Stat label="Dívidas e obrigações" value={<Money value={pos.cardDebt + pos.otherLiabilities} />} tone={pos.cardDebt + pos.otherLiabilities > 0 ? "warn" : undefined} hint={`Faturas: ${f.brl(pos.cardDebt)} · outras: ${f.brl(pos.otherLiabilities)}`} />
      </div>

      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <div className="panel p-5 lg:col-span-2">
          <div className="eyebrow">Receitas x despesas · 12 meses</div>
          <div className="mt-3"><IncomeExpenseChart data={series} /></div>
        </div>
        <div className="panel p-5">
          <div className="eyebrow">Despesas por categoria</div>
          <div className="mt-4">{cur.expensesByCategory.length ? <CategoryBars items={cur.expensesByCategory} /> : <p className="text-sm text-ink-3">Sem despesas no período.</p>}</div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <div className="panel p-5 lg:col-span-2">
          <div className="eyebrow">Evolução do patrimônio líquido</div>
          <div className="mt-3"><AreaSeries data={series} dataKey="netWorth" name="Patrimônio" /></div>
          <p className="text-[11px] text-ink-3 mt-1">Bens entram pelo valor atual a partir da data de aquisição.</p>
        </div>
        <div className="panel p-5">
          <div className="eyebrow">Distribuição dos ativos</div>
          {dist.length ? (
            <>
              <Donut data={dist} height={170} />
              <div className="space-y-1 mt-2">{dist.map((d, i) => <div key={d.name} className="flex justify-between text-xs"><span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: PALETTE[i] }} />{d.name}</span><span className="num">{f.brl(d.value)}</span></div>)}</div>
            </>
          ) : <p className="text-sm text-ink-3 mt-4">Sem ativos registrados.</p>}
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-3 mt-3">
        <div className="panel p-5">
          <div className="eyebrow">Taxa de poupança</div>
          <LineSeries data={series.map((s) => ({ month: s.month, rate: s.savingsRate }))} keys={[{ key: "rate", name: "Taxa", color: "#1f4d3a" }]} percent height={170} />
        </div>
        <div className="panel p-5">
          <div className="eyebrow">Receitas ao longo dos meses</div>
          <LineSeries data={series} keys={[{ key: "income", name: "Receitas", color: "#a8873a" }]} height={170} />
        </div>
        <div className="panel p-5">
          <div className="eyebrow">Aportes em metas</div>
          <LineSeries data={series} keys={[{ key: "goalContributions", name: "Aportes", color: "#5b7c99" }]} height={170} />
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-3 mt-3">
        <div className="panel p-5">
          <div className="eyebrow">Comparação com o período anterior</div>
          <div className="mt-3 space-y-2.5">
            {compare.length ? compare.map((c) => {
              const max = Math.max(c.atual, c.anterior, 1);
              return (
                <div key={c.name}>
                  <div className="flex justify-between text-[13px]"><span>{c.name}</span><span className="num text-ink-2">{f.brl(c.atual)} <span className="text-ink-3">vs {f.brl(c.anterior)}</span></span></div>
                  <div className="h-1.5 bg-paper-2 rounded-full mt-1"><div className="h-full bg-accent rounded-full" style={{ width: `${(c.atual / max) * 100}%` }} /></div>
                  <div className="h-1 bg-paper-2 rounded-full mt-0.5"><div className="h-full bg-[#c9b98f] rounded-full" style={{ width: `${(c.anterior / max) * 100}%` }} /></div>
                </div>
              );
            }) : <p className="text-sm text-ink-3">Sem despesas para comparar.</p>}
          </div>
        </div>
        <div className="panel p-5">
          <div className="flex justify-between items-baseline">
            <div className="eyebrow">Progresso das metas</div>
            <Link href="/metas" className="text-xs text-ink-3 hover:text-ink">Ver todas →</Link>
          </div>
          <div className="mt-3 space-y-3">
            {goals.metrics.filter((m) => m.goal.status === "active").slice(0, 5).map((m) => (
              <div key={m.goal.id}>
                <div className="flex justify-between text-[13px]"><span>{m.goal.name}</span><span className="num text-ink-2">{f.pct(m.progress)}</span></div>
                <div className="mt-1"><Progress value={m.progress} tone={m.health === "atrasada" ? "warn" : "accent"} /></div>
              </div>
            ))}
            {!goals.metrics.length && <p className="text-sm text-ink-3">Nenhuma meta ainda. <Link href="/metas" className="underline">Criar a primeira</Link></p>}
          </div>
          <div className="text-xs text-ink-3 mt-4 pt-3 border-t border-line">Capacidade mensal de acumulação: <span className="num text-ink">{f.brl(cap.monthly)}</span>. {cap.note}</div>
        </div>
      </div>
    </div>
  );
}
