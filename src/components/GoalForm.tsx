"use client";
import { useState } from "react";
import type { FinanceData, Goal } from "@/lib/types";
import { GOAL_CATEGORIES } from "@/lib/types";
import { useFinance, notifyChanged } from "./FinanceProvider";

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const fmt = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

export function GoalForm({ data, goal, onDone }: { data: FinanceData; goal?: Goal | null; onDone: (id?: string) => void }) {
  const { sb, scope } = useFinance();
  const [name, setName] = useState(goal?.name ?? "");
  const [description, setDescription] = useState(goal?.description ?? "");
  const [category, setCategory] = useState(goal?.category ?? "Outros");
  const [target, setTarget] = useState(fmt(goal?.target_amount));
  const [initial, setInitial] = useState(fmt(goal?.initial_amount ?? 0));
  const [startDate, setStartDate] = useState(goal?.start_date ?? new Date().toISOString().slice(0, 10));
  const [targetDate, setTargetDate] = useState(goal?.target_date ?? "");
  const [priority, setPriority] = useState(goal?.priority ?? 3);
  const [importance, setImportance] = useState(goal?.importance ?? 3);
  const [monthly, setMonthly] = useState(fmt(goal?.monthly_plan));
  const [entityId, setEntityId] = useState(goal?.entity_id ?? (scope !== "all" ? scope : data.entities[0]?.id));
  const [linked, setLinked] = useState(goal?.linked_account_id ?? "");
  const [overlaps, setOverlaps] = useState(goal?.overlaps_goal_id ?? "");
  const [imageUrl, setImageUrl] = useState(goal?.image_url ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const t = num(target);
    if (!name.trim()) return setErr("Dê um nome à meta.");
    if (!(t > 0)) return setErr("Informe o valor desejado.");
    const ini = initial ? num(initial) : 0;
    if (ini < 0 || Number.isNaN(ini)) return setErr("Valor já acumulado inválido.");
    if (targetDate && targetDate <= startDate) return setErr("O prazo precisa ser depois da data de início.");
    if (imageUrl && !/^https:\/\//.test(imageUrl)) return setErr("A imagem precisa ser um link https.");
    setBusy(true);
    const row = {
      name: name.trim(), description: description || null, category, target_amount: t, initial_amount: ini,
      start_date: startDate, target_date: targetDate || null, priority, importance,
      monthly_plan: monthly ? num(monthly) : null, entity_id: entityId, linked_account_id: linked || null,
      overlaps_goal_id: overlaps || null, image_url: imageUrl || null, updated_at: new Date().toISOString(),
    };
    const res = goal ? await sb.from("goals").update(row).eq("id", goal.id).select("id").single() : await sb.from("goals").insert(row).select("id").single();
    setBusy(false);
    if (res.error) return setErr(res.error.message);
    notifyChanged();
    onDone(res.data.id);
  }

  const scale = (v: number, set: (n: number) => void, label: string) => (
    <label className="field">{label}
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} onClick={() => set(n)} className={`h-8 w-8 rounded-full text-xs border ${v === n ? "bg-ink text-paper border-ink" : "border-line"}`}>{n}</button>)}
      </div>
    </label>
  );

  return (
    <form onSubmit={save} className="space-y-3">
      <label className="field">Nome da meta<input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: MacBook, Reserva de emergência" autoFocus /></label>
      <label className="field">Descrição<input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">Categoria
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{GOAL_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="field">Ambiente
          <select className="input" value={entityId} onChange={(e) => setEntityId(e.target.value)}>{data.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        </label>
        <label className="field">Valor desejado (R$)<input className="input num" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
        <label className="field">Já acumulado (R$)<input className="input num" inputMode="decimal" value={initial} onChange={(e) => setInitial(e.target.value)} /></label>
        <label className="field">Início<input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
        <label className="field">Prazo desejado<input className="input" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} /></label>
      </div>
      <label className="field">Valor mensal disponível para a meta (opcional)<input className="input num" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="Deixe vazio para o CAPITAL calcular" /></label>
      <div className="grid grid-cols-2 gap-3">
        {scale(priority, setPriority, "Prioridade (5 = mais alta)")}
        {scale(importance, setImportance, "Importância pessoal")}
      </div>
      <label className="field">Conta ou investimento associado
        <select className="input" value={linked} onChange={(e) => setLinked(e.target.value)}>
          <option value="">Nenhum</option>
          {data.accounts.filter((a) => !a.archived && a.type !== "credit_card").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label className="field">Representa o mesmo dinheiro de outra meta?
        <select className="input" value={overlaps} onChange={(e) => setOverlaps(e.target.value)}>
          <option value="">Não</option>
          {data.goals.filter((g) => g.id !== goal?.id).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>
      <label className="field">Imagem de referência (link https, opcional)<input className="input" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} /></label>
      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" className="btn btn-ghost" onClick={() => onDone()}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Salvando…" : goal ? "Salvar" : "Criar meta"}</button>
      </div>
    </form>
  );
}
