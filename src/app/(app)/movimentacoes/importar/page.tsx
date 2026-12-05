"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useFinance, notifyChanged } from "@/components/FinanceProvider";
import { CategorySelect, kindsForTx } from "@/components/CategorySelect";
import { Loading, PageHeader, Pill } from "@/components/ui";
import { brl } from "@/lib/finance";
import { learnRule } from "@/lib/learn";
import { decodeFile, parseStatement, type ParsedStatement } from "@/lib/bank/statement";
import { buildImport, toInsert, NEEDS_COUNTER, type ImportRow, type ImportStatus } from "@/lib/bank/classify";
import type { TxKind } from "@/lib/types";
import { ACCOUNT_TYPE_LABEL, TX_KIND_LABEL } from "@/lib/types";

const KINDS: TxKind[] = ["expense", "income", "card_payment", "investment", "transfer"];

const STATUS: Record<ImportStatus, { label: string; cls: string } | null> = {
  new: null,
  review: { label: "Revise", cls: "bg-[#f6ead2] text-warn" },
  imported: { label: "Já importada", cls: "bg-paper-2 text-ink-3" },
  duplicate: { label: "Possível duplicata", cls: "bg-[#f6ead2] text-warn" },
  needs_account: { label: "Falta a conta", cls: "bg-[#f4e4dc] text-neg" },
};

export default function ImportPage() {
  const { data, sb } = useFinance();
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<{ name: string; parsed: ParsedStatement } | null>(null);
  const [invert, setInvert] = useState(false);
  const [edits, setEdits] = useState<Record<number, Partial<ImportRow>>>({});
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ inserted: number; skipped: number } | null>(null);

  const accounts = useMemo(() => data?.accounts.filter((a) => !a.archived) ?? [], [data]);
  const account = accounts.find((a) => a.id === accountId) ?? accounts.find((a) => a.type === "checking") ?? accounts[0];

  const base = useMemo(() => (data && account && file ? buildImport(file.parsed.lines, account, data, { invert }) : []), [data, account, file, invert]);
  const rows = base.map((r, i) => ({ ...r, ...edits[i] }));

  if (!data) return <Loading />;

  const reset = () => { setEdits({}); setDone(null); setErr(null); };
  const edit = (i: number, patch: Partial<ImportRow>) => setEdits((e) => ({ ...e, [i]: { ...e[i], ...patch } }));

  async function onFile(f: File | undefined) {
    reset();
    if (!f) return setFile(null);
    const parsed = parseStatement(decodeFile(await f.arrayBuffer()), f.name);
    if (!parsed.lines.length) {
      setFile(null);
      return setErr("Não encontrei movimentações neste arquivo. Use o CSV ou OFX exportado pelo app ou site do banco.");
    }
    // OFX de cartão: troca para a conta do cartão.
    let target = account;
    if (parsed.isCreditCard && account?.type !== "credit_card") {
      const card = accounts.find((a) => a.type === "credit_card");
      if (card) { target = card; setAccountId(card.id); }
    }
    // CSV de cartão costuma trazer compras como valores positivos: inverte automaticamente.
    const positives = parsed.lines.filter((l) => l.amount > 0).length;
    setInvert(target?.type === "credit_card" && parsed.format === "csv" && positives > parsed.lines.length / 2);
    setFile({ name: f.name, parsed });
  }

  const selected = rows.filter((r) => r.include);
  const totalIn = selected.filter((r) => r.line.amount > 0).reduce((s, r) => s + r.line.amount, 0);
  const totalOut = selected.filter((r) => r.line.amount < 0).reduce((s, r) => s - r.line.amount, 0);
  const counts = rows.reduce<Record<string, number>>((c, r) => ({ ...c, [r.status]: (c[r.status] ?? 0) + 1 }), {});
  const visible = rows.map((r, i) => [r, i] as const).filter(([r]) => showHidden || r.include || r.status === "new" || r.status === "review" || r.status === "needs_account");

  async function save() {
    if (!account) return;
    setErr(null);
    let payload;
    try {
      payload = selected.map((r) => toInsert(r, account, data!.accounts));
    } catch (e) {
      return setErr((e as Error).message);
    }
    setBusy(true);
    let inserted = 0;
    let skipped = 0;
    for (let i = 0; i < payload.length; i += 200) {
      const chunk = payload.slice(i, i + 200);
      const { error } = await sb.from("transactions").insert(chunk);
      if (!error) { inserted += chunk.length; continue; }
      if (/external_id/.test(error.message) && error.code !== "23505") {
        setBusy(false);
        return setErr("O banco de dados ainda não tem a coluna de importação. Aplique a migração supabase/migrations/0002_bank_import.sql no Supabase.");
      }
      // Algum item do lote já existe: grava um por um e pula os repetidos.
      for (const row of chunk) {
        const r = await sb.from("transactions").insert(row);
        if (!r.error) inserted++;
        else if (r.error.code === "23505") skipped++;
        else { setBusy(false); setDone({ inserted, skipped }); return setErr(`${row.description}: ${r.error.message}`); }
      }
    }
    // Categorias corrigidas na pré-visualização viram preferência para as próximas importações e para o chat.
    const learned = new Set<string>();
    for (const [i, e] of Object.entries(edits)) {
      const r = rows[Number(i)];
      if (!r?.include || !e.categoryId || learned.has(r.merchantKey)) continue;
      learned.add(r.merchantKey);
      await learnRule(sb, r.merchantKey, e.categoryId, account.entity_id);
    }
    setBusy(false);
    setDone({ inserted, skipped });
    setFile(null);
    setEdits({});
    notifyChanged();
  }

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow="Movimentações" title="Importar extrato">
        <Link href="/movimentacoes" className="btn btn-ghost">Voltar</Link>
      </PageHeader>

      <div className="panel p-5 mb-5 grid gap-4 md:grid-cols-[1fr_1fr] items-end">
        <label className="block">
          <span className="eyebrow">Conta do extrato</span>
          <select className="input mt-1" value={account?.id ?? ""} onChange={(e) => { setAccountId(e.target.value); reset(); }}>
            {data.entities.map((en) => (
              <optgroup key={en.id} label={en.name}>
                {accounts.filter((a) => a.entity_id === en.id).map((a) => <option key={a.id} value={a.id}>{a.name} · {ACCOUNT_TYPE_LABEL[a.type]}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="eyebrow">Arquivo CSV ou OFX</span>
          <input type="file" accept=".csv,.ofx,.qfx,.txt,text/csv" className="input mt-1" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <p className="text-xs text-ink-3 md:col-span-2">
          No app ou site do banco, exporte o extrato em OFX (melhor) ou CSV. Nada é enviado para o banco nem para terceiros: o arquivo é lido aqui no navegador.
          Pagamento de fatura e aplicações entram como movimento entre contas, sem contar como despesa. Reimportar o mesmo extrato não duplica.
        </p>
      </div>

      {err && <div className="rounded-xl bg-[#f4e4dc] text-neg text-sm px-4 py-2 mb-4">{err}</div>}
      {done && (
        <div className="panel border-pos px-4 py-3 mb-4 text-sm flex items-center justify-between">
          <span>{done.inserted} {done.inserted === 1 ? "movimentação importada" : "movimentações importadas"}{done.skipped ? `, ${done.skipped} já existiam` : ""}.</span>
          <Link href="/movimentacoes" className="btn btn-ghost !py-1 text-xs">Ver movimentações</Link>
        </div>
      )}

      {file && account && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3 text-sm">
            <span className="text-ink-2">{file.name}: {rows.length} linhas{file.parsed.skipped ? `, ${file.parsed.skipped} ilegíveis` : ""}</span>
            {counts.imported ? <Pill className="bg-paper-2 text-ink-3">{counts.imported} já importadas</Pill> : null}
            {counts.duplicate ? <Pill className="bg-[#f6ead2] text-warn">{counts.duplicate} possíveis duplicatas</Pill> : null}
            <label className="flex items-center gap-1.5 text-xs text-ink-2 ml-auto">
              <input type="checkbox" checked={invert} onChange={(e) => { setInvert(e.target.checked); setEdits({}); }} /> Inverter sinais
            </label>
            <label className="flex items-center gap-1.5 text-xs text-ink-2">
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Mostrar ignoradas
            </label>
          </div>

          <div className="panel divide-y divide-line mb-24">
            {visible.map(([r, i]) => {
              const needs = NEEDS_COUNTER.includes(r.kind);
              const st = STATUS[r.status];
              return (
                <div key={i} className={`px-4 py-3 grid gap-2 md:grid-cols-[24px_88px_1fr_170px_220px_110px] md:items-center ${r.include ? "" : "opacity-55"}`}>
                  <input type="checkbox" checked={r.include} onChange={(e) => edit(i, { include: e.target.checked })} aria-label="Importar esta linha" />
                  <span className="text-xs text-ink-3 num">{r.line.date.split("-").reverse().join("/")}</span>
                  <div className="min-w-0">
                    <div className="text-sm truncate" title={r.line.description}>{r.line.description}</div>
                    {(st || r.note) && (
                      <div className="text-xs text-ink-3 mt-0.5 flex gap-2 items-center flex-wrap">
                        {st && <Pill className={st.cls}>{st.label}</Pill>}{r.note}
                      </div>
                    )}
                  </div>
                  <select className="input !py-1.5 text-xs" value={r.kind} onChange={(e) => {
                    const kind = e.target.value as TxKind;
                    edit(i, { kind, categoryId: null, counterAccountId: NEEDS_COUNTER.includes(kind) ? r.counterAccountId : null });
                  }}>
                    {KINDS.map((k) => <option key={k} value={k}>{TX_KIND_LABEL[k]}</option>)}
                  </select>
                  {needs ? (
                    <select className="input !py-1.5 text-xs" value={r.counterAccountId ?? ""} onChange={(e) => edit(i, { counterAccountId: e.target.value || null, ...(e.target.value && r.status === "needs_account" ? { status: "new" as const, include: true } : {}) })}>
                      <option value="">{r.line.amount < 0 ? "Para a conta…" : "Da conta…"}</option>
                      {accounts.filter((a) => a.id !== account.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  ) : (
                    <CategorySelect className="input !py-1.5 text-xs" categories={data.categories} kinds={kindsForTx(r.kind)} value={r.categoryId} onChange={(id) => edit(i, { categoryId: id })} />
                  )}
                  <span className={`num text-sm text-right whitespace-nowrap ${r.kind === "income" ? "text-pos" : r.kind === "expense" ? "" : "text-ink-3"}`}>
                    {r.line.amount > 0 ? "+" : "−"}{brl(Math.abs(r.line.amount))}
                  </span>
                </div>
              );
            })}
            {visible.length === 0 && <div className="px-4 py-6 text-sm text-ink-3">Tudo deste arquivo já foi importado.</div>}
          </div>

          <div className="fixed bottom-16 md:bottom-0 inset-x-0 md:left-[240px] z-30 bg-card/95 backdrop-blur border-t border-line">
            <div className="max-w-5xl mx-auto px-4 md:px-8 py-3 flex items-center gap-4 text-sm">
              <span>{selected.length} selecionadas</span>
              <span className="text-pos num">+{brl(totalIn)}</span>
              <span className="num">−{brl(totalOut)}</span>
              <button className="btn btn-primary ml-auto" disabled={busy || selected.length === 0} onClick={save}>
                {busy ? "Importando…" : `Importar ${selected.length}`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
