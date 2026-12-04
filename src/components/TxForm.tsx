"use client";
import { useState } from "react";
import type { FinanceData, Transaction, TxKind } from "@/lib/types";
import { TX_KIND_LABEL } from "@/lib/types";
import { normalizeKey, toISO } from "@/lib/finance";
import { learnRule } from "@/lib/learn";
import { useFinance, notifyChanged } from "./FinanceProvider";
import { CategorySelect, kindsForTx } from "./CategorySelect";

const NEEDS_DEST: TxKind[] = ["transfer", "investment", "card_payment"];

const HELP: Record<TxKind, string> = {
  income: "Dinheiro novo entrando (salário, cliente, freela).",
  expense: "Consumo. Compras no cartão entram aqui, na conta do cartão.",
  transfer: "Entre contas suas. Não é receita nem despesa. Da MAUV para a conta pessoal = pró-labore/distribuição.",
  investment: "Dinheiro indo para investimentos. Não é despesa.",
  card_payment: "Pagamento da fatura. Não é despesa: as compras já foram registradas.",
  asset_purchase: "Compra de um bem (equipamento, veículo). Não é consumo; vira patrimônio.",
};

export function TxForm({ data, tx, onDone }: { data: FinanceData; tx?: Transaction | null; onDone: () => void }) {
  const { sb } = useFinance();
  const firstEntity = data.entities[0]?.id ?? "";
  const [kind, setKind] = useState<TxKind>(tx?.kind ?? "expense");
  const [amount, setAmount] = useState(tx ? String(tx.amount).replace(".", ",") : "");
  const [date, setDate] = useState(tx?.occurred_on ?? toISO(new Date()));
  const [description, setDescription] = useState(tx?.description ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(tx?.category_id ?? null);
  const [entityId, setEntityId] = useState(tx?.entity_id ?? firstEntity);
  const accountsOf = (e: string) => data.accounts.filter((a) => !a.archived && (a.entity_id === e || NEEDS_DEST.includes(kind)));
  const [accountId, setAccountId] = useState(tx?.account_id ?? data.accounts.find((a) => a.entity_id === firstEntity && a.type === "checking")?.id ?? "");
  const [toAccountId, setToAccountId] = useState(tx?.to_account_id ?? "");
  const [recurring, setRecurring] = useState(tx?.is_recurring ?? false);
  const [status, setStatus] = useState(tx?.status ?? "confirmed");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const value = Number(amount.replace(/\./g, "").replace(",", "."));
    if (!(value > 0)) return setErr("Informe um valor maior que zero.");
    if (!description.trim()) return setErr("Informe uma descrição.");
    if (!accountId) return setErr("Escolha a conta.");
    if (NEEDS_DEST.includes(kind) && (!toAccountId || toAccountId === accountId)) return setErr("Escolha uma conta de destino diferente da origem.");
    setBusy(true);
    const row = {
      entity_id: data.accounts.find((a) => a.id === accountId)?.entity_id ?? entityId,
      kind, amount: value, occurred_on: date, description: description.trim(),
      category_id: kind === "card_payment" ? null : categoryId,
      account_id: accountId, to_account_id: NEEDS_DEST.includes(kind) ? toAccountId : null,
      is_recurring: recurring, recurrence: recurring ? "monthly" : null,
      merchant_key: tx?.merchant_key ?? normalizeKey(description),
      status,
    };
    let error;
    let assetId: string | null = tx?.asset_id ?? null;
    if (!tx && kind === "asset_purchase") {
      const r = await sb.from("assets").insert({ entity_id: row.entity_id, name: row.description, value, acquired_on: date }).select("id").single();
      if (r.error) { setErr(r.error.message); setBusy(false); return; }
      assetId = r.data.id;
    }
    if (tx) ({ error } = await sb.from("transactions").update(row).eq("id", tx.id));
    else ({ error } = await sb.from("transactions").insert({ ...row, asset_id: assetId, source: "manual" }));
    if (error) { setErr(error.message); setBusy(false); return; }
    if (tx && categoryId && categoryId !== tx.category_id) await learnRule(sb, row.merchant_key || row.description, categoryId, row.entity_id);
    notifyChanged();
    setBusy(false);
    onDone();
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(TX_KIND_LABEL) as TxKind[]).map((k) => (
          <button type="button" key={k} onClick={() => setKind(k)}
            className={`rounded-full px-3 py-1 text-xs border ${kind === k ? "bg-ink text-paper border-ink" : "border-line text-ink-2"}`}>{TX_KIND_LABEL[k]}</button>
        ))}
      </div>
      <p className="text-xs text-ink-3">{HELP[kind]}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">Valor (R$)<input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus /></label>
        <label className="field">Data<input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <label className="field">Descrição<input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} /></label>
      {kind !== "card_payment" && (
        <label className="field">Categoria<CategorySelect categories={data.categories} kinds={kindsForTx(kind)} value={categoryId} onChange={setCategoryId} /></label>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="field">Ambiente
          <select className="input" value={entityId} onChange={(e) => setEntityId(e.target.value)}>
            {data.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className="field">{NEEDS_DEST.includes(kind) ? "Conta de origem" : kind === "income" ? "Conta que recebeu" : "Conta / cartão"}
          <select className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Escolha…</option>
            {accountsOf(entityId).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>
      {NEEDS_DEST.includes(kind) && (
        <label className="field">Conta de destino
          <select className="input" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
            <option value="">Escolha…</option>
            {data.accounts.filter((a) => !a.archived && a.id !== accountId && (kind !== "card_payment" || a.type === "credit_card") && (kind !== "investment" || a.type === "investment")).map((a) => (
              <option key={a.id} value={a.id}>{a.name} · {data.entities.find((x) => x.id === a.entity_id)?.name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} /> Recorrente (mensal)</label>
        {tx?.status === "pending" && <label className="flex items-center gap-2"><input type="checkbox" checked={status === "confirmed"} onChange={(e) => setStatus(e.target.checked ? "confirmed" : "pending")} /> Confirmada</label>}
      </div>
      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" className="btn btn-ghost" onClick={onDone}>Cancelar</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Salvando…" : tx ? "Salvar alterações" : "Registrar"}</button>
      </div>
    </form>
  );
}
