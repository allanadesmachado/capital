"use client";
import { useEffect, useState } from "react";
import { useFinance, notifyChanged } from "@/components/FinanceProvider";
import { Loading, Modal, PageHeader } from "@/components/ui";
import { brl, accountBalances, toISO } from "@/lib/finance";
import { ACCOUNT_TYPE_LABEL } from "@/lib/types";
import type { Account, AccountType, CategoryKind, Profile } from "@/lib/types";

const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const KIND_LABEL: Record<CategoryKind, string> = { expense: "Despesas", income: "Receitas", asset: "Patrimônio", liability: "Obrigações" };

function AccountForm({ account, onDone }: { account: Account | null; onDone: () => void }) {
  const { data, sb } = useFinance();
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "checking");
  const [entityId, setEntityId] = useState(account?.entity_id ?? data!.entities[0].id);
  const [opening, setOpening] = useState(account ? String(account.opening_balance).replace(".", ",") : "0");
  const [openingDate, setOpeningDate] = useState(account?.opening_date ?? toISO(new Date()));
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const v = num(opening);
    if (!name.trim() || Number.isNaN(v)) return setErr("Preencha nome e saldo.");
    const row = { name: name.trim(), type, entity_id: entityId, opening_balance: v, opening_date: openingDate };
    const { error } = account ? await sb.from("accounts").update(row).eq("id", account.id) : await sb.from("accounts").insert(row);
    if (error) return setErr(error.message.includes("duplicate") ? "Já existe uma conta com esse nome." : error.message);
    notifyChanged();
    onDone();
  }
  async function archive() {
    await sb.from("accounts").update({ archived: !account!.archived }).eq("id", account!.id);
    notifyChanged();
    onDone();
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <label className="field">Nome<input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">Tipo<select className="input" value={type} onChange={(e) => setType(e.target.value as AccountType)}>{Object.entries(ACCOUNT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">Ambiente<select className="input" value={entityId} onChange={(e) => setEntityId(e.target.value)}>{data!.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="field">Saldo em {openingDate.split("-").reverse().join("/")} (R$)<input className="input num" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></label>
        <label className="field">Data do saldo<input className="input" type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} /></label>
      </div>
      <p className="text-xs text-ink-3">{type === "credit_card" ? "Cartão: informe a fatura em aberto como valor negativo (ex.: -850). Compras novas devem ser registradas como despesa neste cartão." : "Informe o saldo real da conta na data escolhida. Movimentações a partir dessa data atualizam o saldo."}</p>
      {err && <p className="text-sm text-neg">{err}</p>}
      <div className="flex justify-between pt-2">
        {account ? <button type="button" className="text-xs text-ink-3" onClick={archive}>{account.archived ? "Reativar" : "Arquivar"}</button> : <span />}
        <button className="btn btn-primary">Salvar</button>
      </div>
    </form>
  );
}

function ProfileForm({ profile: p }: { profile: Profile }) {
  const { sb } = useFinance();
  const [profile, setProfile] = useState({
    name: p.display_name ?? "", months: String(p.emergency_months),
    income: p.monthly_income_estimate != null ? String(p.monthly_income_estimate).replace(".", ",") : "",
    expense: p.monthly_expense_estimate != null ? String(p.monthly_expense_estimate).replace(".", ",") : "",
    threshold: String(p.confirm_threshold).replace(".", ","),
  });
  const [saved, setSaved] = useState(false);
  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    await sb.from("profiles").update({
      display_name: profile.name || null, emergency_months: Number(profile.months) || 6,
      monthly_income_estimate: profile.income ? num(profile.income) : null,
      monthly_expense_estimate: profile.expense ? num(profile.expense) : null,
      confirm_threshold: num(profile.threshold) || 1000,
    }).eq("id", p.id);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    notifyChanged();
  }

  return (
        <form onSubmit={saveProfile} className="panel p-5 grid md:grid-cols-2 gap-3">
          <label className="field">Como quer ser chamado(a)<input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
          <label className="field">Meses de despesas na reserva de emergência<input className="input" type="number" min={1} max={24} value={profile.months} onChange={(e) => setProfile({ ...profile, months: e.target.value })} /></label>
          <label className="field">Renda mensal estimada (R$)<input className="input num" inputMode="decimal" value={profile.income} onChange={(e) => setProfile({ ...profile, income: e.target.value })} /></label>
          <label className="field">Gasto mensal estimado (R$)<input className="input num" inputMode="decimal" value={profile.expense} onChange={(e) => setProfile({ ...profile, expense: e.target.value })} /></label>
          <label className="field">Pedir confirmação no chat a partir de (R$)<input className="input num" inputMode="decimal" value={profile.threshold} onChange={(e) => setProfile({ ...profile, threshold: e.target.value })} /></label>
          <div className="flex items-end justify-end gap-3"><span className="text-xs text-accent">{saved ? "Salvo" : ""}</span><button className="btn btn-primary">Salvar</button></div>
          <p className="text-xs text-ink-3 md:col-span-2">Renda e gasto estimados só são usados enquanto não houver um mês completo registrado, e sempre aparecem como estimativa.</p>
        </form>
  );
}

export default function Settings() {
  const { data, sb } = useFinance();
  const [accForm, setAccForm] = useState<{ account: Account | null } | null>(null);
  const [newCat, setNewCat] = useState({ name: "", kind: "expense" as CategoryKind, parent: "" });
  const [email, setEmail] = useState("");

  useEffect(() => { sb.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? "")); }, [sb]);

  if (!data) return <Loading />;
  const bal = accountBalances(data);

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCat.name.trim()) return;
    const parent = data!.categories.find((c) => c.id === newCat.parent);
    const { error } = await sb.from("categories").insert({ name: newCat.name.trim(), kind: parent?.kind ?? newCat.kind, parent_id: newCat.parent || null });
    if (error) return alert(error.message.includes("duplicate") ? "Essa categoria já existe." : error.message);
    setNewCat({ ...newCat, name: "" });
    notifyChanged();
  }
  async function renameCategory(id: string, current: string) {
    const name = window.prompt("Novo nome da categoria", current);
    if (!name || name === current) return;
    await sb.from("categories").update({ name }).eq("id", id);
    notifyChanged();
  }
  async function toggleCategory(id: string, archived: boolean) {
    await sb.from("categories").update({ archived: !archived }).eq("id", id);
    notifyChanged();
  }
  async function deleteRule(id: string) {
    await sb.from("category_rules").delete().eq("id", id);
    notifyChanged();
  }
  function backup() {
    const blob = new Blob([JSON.stringify({ exportado_em: new Date().toISOString(), ...data }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `capital-backup-${toISO(new Date())}.json`;
    a.click();
  }

  const catsByKind = (k: CategoryKind) => data.categories.filter((c) => c.kind === k && !c.parent_id).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-8 space-y-10">
      <PageHeader eyebrow={email} title="Configurações" />

      <section>
        <h2 className="display text-2xl mb-3">Perfil e premissas</h2>
        {data.profile && <ProfileForm key={data.profile.id} profile={data.profile} />}
      </section>

      <section>
        <div className="flex items-center justify-between mb-3"><h2 className="display text-2xl">Contas e cartões</h2><button className="btn btn-ghost" onClick={() => setAccForm({ account: null })}>+ Conta</button></div>
        <div className="panel divide-y divide-line">
          {data.accounts.map((a) => (
            <button key={a.id} onClick={() => setAccForm({ account: a })} className={`w-full flex justify-between items-center px-4 py-3 text-sm hover:bg-paper/60 ${a.archived ? "opacity-50" : ""}`}>
              <div className="text-left"><div>{a.name}</div><div className="text-xs text-ink-3">{ACCOUNT_TYPE_LABEL[a.type]} · {data.entities.find((e) => e.id === a.entity_id)?.name} · saldo inicial {brl(a.opening_balance)}</div></div>
              <span className="num">{brl(bal.get(a.id) ?? 0)}</span>
            </button>
          ))}
        </div>
        <p className="text-xs text-ink-3 mt-2">Comece informando o saldo atual de cada conta. Integração bancária (Open Finance) ainda não está implementada.</p>
      </section>

      <section>
        <h2 className="display text-2xl mb-3">Categorias</h2>
        <form onSubmit={addCategory} className="panel p-4 flex flex-wrap gap-2 items-end mb-3">
          <label className="field flex-1 min-w-40">Nova categoria<input className="input" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} /></label>
          <label className="field">Dentro de
            <select className="input" value={newCat.parent} onChange={(e) => setNewCat({ ...newCat, parent: e.target.value })}>
              <option value="">(categoria principal)</option>
              {(["expense", "income", "asset", "liability"] as CategoryKind[]).map((k) => <optgroup key={k} label={KIND_LABEL[k]}>{catsByKind(k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
            </select>
          </label>
          {!newCat.parent && <label className="field">Tipo<select className="input" value={newCat.kind} onChange={(e) => setNewCat({ ...newCat, kind: e.target.value as CategoryKind })}>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          <button className="btn btn-primary">Adicionar</button>
        </form>
        <div className="grid md:grid-cols-2 gap-3">
          {(["expense", "income", "asset", "liability"] as CategoryKind[]).map((k) => (
            <div key={k} className="panel p-4">
              <div className="eyebrow mb-2">{KIND_LABEL[k]}</div>
              {catsByKind(k).map((p) => (
                <div key={p.id} className="text-sm py-1">
                  <div className={`flex justify-between group ${p.archived ? "opacity-40" : ""}`}>
                    <button onClick={() => renameCategory(p.id, p.name)} className="hover:underline">{p.name}</button>
                    <button onClick={() => toggleCategory(p.id, p.archived)} className="text-xs text-ink-3 opacity-0 group-hover:opacity-100">{p.archived ? "reativar" : "arquivar"}</button>
                  </div>
                  <div className="pl-3 text-xs text-ink-3 flex flex-wrap gap-x-2">
                    {data.categories.filter((c) => c.parent_id === p.id).map((c) => (
                      <button key={c.id} onClick={() => renameCategory(c.id, c.name)} onContextMenu={(e) => { e.preventDefault(); toggleCategory(c.id, c.archived); }} className={`hover:text-ink ${c.archived ? "line-through" : ""}`}>{c.name}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="text-xs text-ink-3 mt-2">Clique para renomear. Arquivar esconde a categoria sem apagar o histórico.</p>
      </section>

      <section>
        <h2 className="display text-2xl mb-3">Preferências aprendidas</h2>
        <div className="panel divide-y divide-line">
          {data.rules.map((r) => {
            const c = data.categories.find((x) => x.id === r.category_id);
            const p = c?.parent_id ? data.categories.find((x) => x.id === c.parent_id) : null;
            return (
              <div key={r.id} className="flex justify-between items-center px-4 py-2.5 text-sm">
                <span><span className="font-medium">&quot;{r.pattern}&quot;</span> → {p ? `${p.name} › ` : ""}{c?.name} <span className="text-xs text-ink-3">· {r.hits}×</span></span>
                <button className="text-xs text-ink-3 hover:text-neg" onClick={() => deleteRule(r.id)}>esquecer</button>
              </div>
            );
          })}
          {!data.rules.length && <p className="px-4 py-3 text-sm text-ink-3">Quando você corrigir uma categoria, o CAPITAL guarda a preferência aqui.</p>}
        </div>
      </section>

      <section>
        <h2 className="display text-2xl mb-3">Dados</h2>
        <div className="panel p-5 flex flex-wrap gap-2 items-center">
          <button className="btn btn-ghost" onClick={backup}>Baixar backup completo (JSON)</button>
          <a className="btn btn-ghost" href="/movimentacoes">Exportar movimentações (CSV)</a>
          <p className="text-xs text-ink-3 w-full mt-2">Todas as alterações em movimentações, metas, contas e categorias ficam registradas no histórico do banco. Seus dados são privados: cada linha é protegida por usuário no próprio banco (RLS).</p>
        </div>
      </section>

      <Modal open={!!accForm} onClose={() => setAccForm(null)} title={accForm?.account ? "Editar conta" : "Nova conta"}>
        {accForm && <AccountForm account={accForm.account} onDone={() => setAccForm(null)} />}
      </Modal>
    </div>
  );
}
