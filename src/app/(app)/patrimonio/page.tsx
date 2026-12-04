"use client";
import { useState } from "react";
import { useFinance, notifyChanged } from "@/components/FinanceProvider";
import { ScopeSwitch } from "@/components/Shell";
import { Loading, Modal, Money, PageHeader, Stat } from "@/components/ui";
import * as f from "@/lib/finance";
import { ACCOUNT_TYPE_LABEL } from "@/lib/types";
import type { Asset, Liability } from "@/lib/types";

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const ASSET_TYPES: Record<string, string> = { real_estate: "Imóvel", vehicle: "Veículo", equipment: "Equipamento", business: "Participação em empresa", other: "Outro" };
const LIAB_TYPES: Record<string, string> = { loan: "Empréstimo", financing: "Financiamento", tax: "Imposto", other: "Outra dívida" };

function ItemForm({ kind, item, onDone }: { kind: "asset" | "liability"; item: Asset | Liability | null; onDone: () => void }) {
  const { data, sb, scope } = useFinance();
  const [name, setName] = useState(item?.name ?? "");
  const [type, setType] = useState(item?.type ?? (kind === "asset" ? "other" : "loan"));
  const [value, setValue] = useState(item ? String(kind === "asset" ? (item as Asset).value : (item as Liability).balance).replace(".", ",") : "");
  const [entityId, setEntityId] = useState(item?.entity_id ?? (scope !== "all" ? scope : data!.entities[0].id));
  const [payment, setPayment] = useState(kind === "liability" && item ? String((item as Liability).monthly_payment ?? "").replace(".", ",") : "");
  const [rate, setRate] = useState(kind === "liability" && item && (item as Liability).interest_rate_monthly != null ? String(((item as Liability).interest_rate_monthly! * 100)).replace(".", ",") : "");
  const [err, setErr] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const v = num(value);
    if (!name.trim() || !(v >= 0)) return setErr("Preencha nome e valor.");
    const table = kind === "asset" ? "assets" : "liabilities";
    const row: Record<string, unknown> = { name: name.trim(), type, entity_id: entityId, updated_at: new Date().toISOString() };
    if (kind === "asset") row.value = v;
    else { row.balance = v; row.monthly_payment = payment ? num(payment) : null; row.interest_rate_monthly = rate ? num(rate) / 100 : null; }
    const { error } = item ? await sb.from(table).update(row).eq("id", item.id) : await sb.from(table).insert(row);
    if (error) return setErr(error.message);
    notifyChanged();
    onDone();
  }
  async function archive() {
    await sb.from(kind === "asset" ? "assets" : "liabilities").update({ archived: true }).eq("id", item!.id);
    notifyChanged();
    onDone();
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <label className="field">Nome<input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">Tipo<select className="input" value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(kind === "asset" ? ASSET_TYPES : LIAB_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">Ambiente<select className="input" value={entityId} onChange={(e) => setEntityId(e.target.value)}>{data!.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      </div>
      <label className="field">{kind === "asset" ? "Valor atual estimado (R$)" : "Saldo devedor (R$)"}<input className="input num" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></label>
      {kind === "liability" && (
        <div className="grid grid-cols-2 gap-3">
          <label className="field">Parcela mensal (R$)<input className="input num" inputMode="decimal" value={payment} onChange={(e) => setPayment(e.target.value)} /></label>
          <label className="field">Juros ao mês (%)<input className="input num" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
        </div>
      )}
      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex justify-between pt-2">
        {item ? <button type="button" className="text-xs text-neg" onClick={archive}>Arquivar</button> : <span />}
        <button className="btn btn-primary">Salvar</button>
      </div>
    </form>
  );
}

export default function Wealth() {
  const { data, scope } = useFinance();
  const [form, setForm] = useState<{ kind: "asset" | "liability"; item: Asset | Liability | null } | null>(null);
  if (!data) return <Loading />;
  const pos = f.position(data, scope);
  const reserved = f.reservedInGoals(data, scope);
  const inScope = (e: string) => scope === "all" || e === scope;
  const assets = data.assets.filter((a) => !a.archived && inScope(a.entity_id));
  const liabs = data.liabilities.filter((a) => !a.archived && inScope(a.entity_id));

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-8">
      <PageHeader eyebrow="Ativos e passivos" title="Patrimônio"><ScopeSwitch /></PageHeader>

      <div className="panel p-6">
        <div className="eyebrow">Patrimônio líquido</div>
        <Money value={pos.netWorth} className="display text-5xl block mt-2" />
        <div className="text-xs text-ink-3 mt-2 num">
          {f.brl(pos.available)} disponível + {f.brl(pos.invested)} investido + {f.brl(pos.otherAssets)} em bens − {f.brl(pos.cardDebt)} em faturas − {f.brl(pos.otherLiabilities)} em dívidas
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
        <Stat label="Disponível" value={<Money value={pos.available} />} hint={`${f.brl(reserved)} reservado em metas`} />
        <Stat label="Investido" value={<Money value={pos.invested} />} />
        <Stat label="Bens" value={<Money value={pos.otherAssets} />} />
        <Stat label="Dívidas" value={<Money value={pos.cardDebt + pos.otherLiabilities} />} tone={pos.cardDebt + pos.otherLiabilities > 0 ? "warn" : undefined} />
      </div>

      <h2 className="display text-2xl mt-8 mb-3">Contas</h2>
      <div className="panel divide-y divide-line">
        {pos.byAccount.map(({ account, balance }) => (
          <div key={account.id} className="flex justify-between items-center px-4 py-3 text-sm">
            <div><div>{account.name}</div><div className="text-xs text-ink-3">{ACCOUNT_TYPE_LABEL[account.type]} · {data.entities.find((e) => e.id === account.entity_id)?.name}</div></div>
            <Money value={balance} className={balance < 0 ? "text-neg" : ""} />
          </div>
        ))}
      </div>
      <p className="text-xs text-ink-3 mt-2">Saldos calculados a partir do saldo inicial (em Configurações) mais as movimentações confirmadas.</p>

      <div className="flex items-center justify-between mt-8 mb-3"><h2 className="display text-2xl">Bens</h2><button className="btn btn-ghost" onClick={() => setForm({ kind: "asset", item: null })}>+ Bem</button></div>
      <div className="panel divide-y divide-line">
        {assets.map((a) => (
          <button key={a.id} onClick={() => setForm({ kind: "asset", item: a })} className="w-full flex justify-between items-center px-4 py-3 text-sm hover:bg-paper/60">
            <div className="text-left"><div>{a.name}</div><div className="text-xs text-ink-3">{ASSET_TYPES[a.type] ?? a.type}</div></div><Money value={a.value} />
          </button>
        ))}
        {!assets.length && <p className="px-4 py-3 text-sm text-ink-3">Nenhum bem cadastrado (imóvel, veículo, equipamentos, participação na MAUV).</p>}
      </div>

      <div className="flex items-center justify-between mt-8 mb-3"><h2 className="display text-2xl">Dívidas e obrigações</h2><button className="btn btn-ghost" onClick={() => setForm({ kind: "liability", item: null })}>+ Dívida</button></div>
      <div className="panel divide-y divide-line">
        {liabs.map((l) => (
          <button key={l.id} onClick={() => setForm({ kind: "liability", item: l })} className="w-full flex justify-between items-center px-4 py-3 text-sm hover:bg-paper/60">
            <div className="text-left"><div>{l.name}</div><div className="text-xs text-ink-3">{LIAB_TYPES[l.type] ?? l.type}{l.interest_rate_monthly != null ? ` · ${(l.interest_rate_monthly * 100).toFixed(2).replace(".", ",")}% a.m.` : ""}</div></div><Money value={l.balance} className="text-neg" />
          </button>
        ))}
        {pos.cardDebt > 0 && <div className="flex justify-between px-4 py-3 text-sm"><span>Faturas de cartão em aberto</span><Money value={pos.cardDebt} className="text-neg" /></div>}
        {!liabs.length && pos.cardDebt === 0 && <p className="px-4 py-3 text-sm text-ink-3">Nenhuma dívida registrada.</p>}
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.kind === "asset" ? "Bem" : "Dívida"}>
        {form && <ItemForm kind={form.kind} item={form.item} onDone={() => setForm(null)} />}
      </Modal>
    </div>
  );
}
