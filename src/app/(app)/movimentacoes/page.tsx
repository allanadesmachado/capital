"use client";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useFinance, notifyChanged } from "@/components/FinanceProvider";
import { ScopeSwitch } from "@/components/Shell";
import { TxForm } from "@/components/TxForm";
import { Empty, Loading, Modal, PageHeader, Pill } from "@/components/ui";
import { brl, categoryLabel, indexBy, normalizeKey, periodRange, toISO, type PeriodKey } from "@/lib/finance";
import type { Transaction } from "@/lib/types";
import { TX_KIND_LABEL } from "@/lib/types";

const PERIODS: { key: PeriodKey | "all"; label: string }[] = [
  { key: "day", label: "Hoje" }, { key: "week", label: "Semana" }, { key: "month", label: "Mês" },
  { key: "quarter", label: "Trimestre" }, { key: "year", label: "Ano" }, { key: "all", label: "Tudo" },
];

function csvCell(v: unknown) {
  const s = v == null ? "" : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function Inner() {
  const { data, scope, sb } = useFinance();
  const params = useSearchParams();
  const router = useRouter();
  const [period, setPeriod] = useState<PeriodKey | "all">("month");
  const [kind, setKind] = useState<string>("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);

  const editId = params.get("edit");
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const linked = editId && editId !== dismissedId ? data?.transactions.find((x) => x.id === editId) ?? null : null;
  const current = editing ?? linked;

  const list = useMemo(() => {
    if (!data) return [];
    const range = period === "all" ? null : periodRange(period);
    const nq = normalizeKey(q);
    return data.transactions.filter((t) =>
      (scope === "all" || t.entity_id === scope || data.accounts.find((a) => a.id === t.to_account_id)?.entity_id === scope) &&
      (!range || (t.occurred_on >= toISO(range.start) && t.occurred_on <= toISO(range.end))) &&
      (!kind || t.kind === kind) &&
      (!nq || normalizeKey(t.description).includes(nq)));
  }, [data, scope, period, kind, q]);

  if (!data) return <Loading />;
  const cats = indexBy(data.categories);
  const accs = indexBy(data.accounts);
  const pending = data.transactions.filter((t) => t.status === "pending");

  function exportCsv() {
    const header = ["data", "tipo", "status", "descricao", "valor", "categoria", "conta", "conta_destino", "ambiente", "recorrente", "origem"];
    const rows = list.map((t) => [t.occurred_on, TX_KIND_LABEL[t.kind], t.status, t.description, String(t.amount).replace(".", ","), categoryLabel(t.category_id, cats),
      accs.get(t.account_id)?.name, t.to_account_id ? accs.get(t.to_account_id)?.name : "", data!.entities.find((e) => e.id === t.entity_id)?.name, t.is_recurring ? "sim" : "não", t.source]);
    const csv = "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `capital-movimentacoes-${toISO(new Date())}.csv`;
    a.click();
  }

  async function confirmAll() {
    await sb.from("transactions").update({ status: "confirmed" }).in("id", pending.map((p) => p.id));
    notifyChanged();
  }

  const closeEdit = () => { setEditing(null); if (editId) { setDismissedId(editId); router.replace("/movimentacoes"); } };
  const byDay = list.reduce<Record<string, Transaction[]>>((acc, t) => { (acc[t.occurred_on] ||= []).push(t); return acc; }, {});

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow="Finanças" title="Movimentações">
        <ScopeSwitch />
        <Link href="/movimentacoes/importar" className="btn btn-ghost">Importar extrato</Link>
        <button className="btn btn-ghost" onClick={exportCsv}>Exportar CSV</button>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>+ Nova</button>
      </PageHeader>

      {pending.length > 0 && (
        <div className="panel border-dashed border-warn px-4 py-3 mb-4 flex items-center justify-between text-sm">
          <span>{pending.length} {pending.length === 1 ? "movimentação aguarda" : "movimentações aguardam"} confirmação e ainda não entram nos cálculos.</span>
          <button className="btn btn-ghost !py-1 text-xs" onClick={confirmAll}>Confirmar todas</button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-5 items-center">
        <div className="inline-flex rounded-full border border-line bg-card p-0.5 text-[13px]">
          {PERIODS.map((p) => <button key={p.key} onClick={() => setPeriod(p.key)} className={`px-3 py-1 rounded-full ${period === p.key ? "bg-ink text-paper" : "text-ink-2"}`}>{p.label}</button>)}
        </div>
        <select className="input !w-auto !rounded-full !py-1.5" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Todos os tipos</option>
          {Object.entries(TX_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="input !w-56 !rounded-full !py-1.5" placeholder="Buscar descrição…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {list.length === 0 ? (
        <Empty title="Nada por aqui ainda">Registre pelo assistente (&quot;Gastei R$ 32 no almoço&quot;) ou pelo botão Nova.</Empty>
      ) : (
        <div className="space-y-5">
          {Object.entries(byDay).map(([day, items]) => (
            <div key={day}>
              <div className="eyebrow mb-2">{new Date(day + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" })}</div>
              <div className="panel divide-y divide-line">
                {items.map((t) => {
                  const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "−" : "";
                  return (
                    <button key={t.id} onClick={() => setEditing(t)} className="w-full text-left flex items-center gap-3 px-4 py-3 hover:bg-paper/60 transition">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm truncate">{t.description}</span>
                          {t.kind !== "income" && t.kind !== "expense" && <Pill className="bg-paper-2 text-ink-2">{TX_KIND_LABEL[t.kind]}</Pill>}
                          {t.status === "pending" && <Pill className="bg-[#f6ead2] text-warn">Pendente</Pill>}
                          {t.is_recurring && <Pill className="bg-accent-soft text-accent">Recorrente</Pill>}
                        </div>
                        <div className="text-xs text-ink-3 mt-0.5 truncate">
                          {t.category_id ? categoryLabel(t.category_id, cats) : "Sem categoria"} · {accs.get(t.account_id)?.name}{t.to_account_id ? ` → ${accs.get(t.to_account_id)?.name}` : ""}
                          {scope === "all" && ` · ${data.entities.find((e) => e.id === t.entity_id)?.name}`}
                        </div>
                      </div>
                      <div className={`num text-sm whitespace-nowrap ${t.kind === "income" ? "text-pos" : t.kind === "expense" ? "" : "text-ink-3"}`}>{sign}{brl(t.amount)}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Nova movimentação">
        <TxForm data={data} onDone={() => setCreating(false)} />
      </Modal>
      <Modal open={!!current} onClose={closeEdit} title="Editar movimentação">
        {current && (
          <>
            <TxForm key={current.id} data={data} tx={current} onDone={closeEdit} />
            <button className="text-xs text-neg mt-4" onClick={async () => {
              if (!window.confirm("Excluir esta movimentação?")) return;
              await sb.from("transactions").update({ deleted_at: new Date().toISOString() }).eq("id", current.id);
              notifyChanged();
              closeEdit();
            }}>Excluir movimentação</button>
          </>
        )}
      </Modal>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={<Loading />}><Inner /></Suspense>;
}
