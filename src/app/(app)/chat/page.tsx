"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Card, StoredMessageContent } from "@/lib/cards";
import { brl, position, reservedInGoals } from "@/lib/finance";
import { useFinance, notifyChanged } from "@/components/FinanceProvider";
import { ChatCard } from "@/components/ChatCards";
import { Markdown } from "@/components/Markdown";
import { Logo } from "@/components/Logo";

interface Msg {
  id: string;
  role: "user" | "assistant";
  text: string;
  cards: Card[];
  status?: string | null;
  error?: string | null;
  streaming?: boolean;
}
interface Conv { id: string; title: string; updated_at: string }

const SUGGESTIONS = [
  "Quanto gastei hoje?",
  "Como está minha situação financeira?",
  "Quais metas estão mais próximas de serem concluídas?",
  "Quanto posso gastar até o final do mês?",
  "Como posso aumentar meu patrimônio?",
];
const EXAMPLES = ["Gastei R$ 32 no almoço", "Recebi R$ 1.500 de um cliente da MAUV", "Paguei R$ 89 de academia"];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export default function ChatPage() {
  const { sb, data } = useFinance();
  const [convs, setConvs] = useState<Conv[]>([]);
  const [convId, setConvId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadConvs = useCallback(async () => {
    const { data } = await sb.from("conversations").select("id,title,updated_at").order("updated_at", { ascending: false }).limit(50);
    setConvs(data ?? []);
  }, [sb]);

  useEffect(() => {
    let alive = true;
    sb.from("conversations").select("id,title,updated_at").order("updated_at", { ascending: false }).limit(50)
      .then(({ data }) => { if (alive) setConvs(data ?? []); });
    return () => { alive = false; };
  }, [sb]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs]);

  async function openConv(id: string) {
    setShowHistory(false);
    setConvId(id);
    const { data } = await sb.from("messages").select("id,role,content").eq("conversation_id", id).order("created_at");
    setMsgs((data ?? []).map((m) => {
      const c = m.content as StoredMessageContent;
      return { id: m.id, role: m.role, text: c.text, cards: c.cards ?? [] };
    }));
  }

  function newConv() {
    setConvId(null);
    setMsgs([]);
    setShowHistory(false);
    inputRef.current?.focus();
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    const aid = `a-${Date.now()}`;
    setMsgs((m) => [...m, { id: `u-${Date.now()}`, role: "user", text: message, cards: [] }, { id: aid, role: "assistant", text: "", cards: [], status: "Pensando…", streaming: true }]);
    const patch = (fn: (m: Msg) => Msg) => setMsgs((all) => all.map((m) => (m.id === aid ? fn(m) : m)));
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, conversationId: convId }) });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ error: "Falha na conexão" }));
        patch((m) => ({ ...m, streaming: false, status: null, error: err.error ?? "Erro" }));
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let touched = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const e = JSON.parse(line);
          if (e.type === "conversation") { if (!convId) setConvId(e.id); }
          else if (e.type === "text") patch((m) => ({ ...m, text: m.text + e.delta, status: null }));
          else if (e.type === "status") patch((m) => ({ ...m, status: e.label }));
          else if (e.type === "card") { touched = true; patch((m) => ({ ...m, cards: [...m.cards, e.card] })); }
          else if (e.type === "error") patch((m) => ({ ...m, error: e.message }));
        }
      }
      patch((m) => ({ ...m, streaming: false, status: null }));
      if (touched) notifyChanged();
      loadConvs();
    } catch {
      patch((m) => ({ ...m, streaming: false, status: null, error: "Conexão interrompida." }));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  const pos = data ? position(data, "all") : null;
  const free = data && pos ? pos.available - reservedInGoals(data, "all") : null;
  const empty = msgs.length === 0;
  const name = data?.profile?.display_name;

  return (
    <div className="flex h-[calc(100vh-64px)] md:h-screen">
      {/* Histórico */}
      <aside className={`${showHistory ? "fixed inset-0 z-30 bg-paper p-4" : "hidden"} lg:static lg:block lg:w-64 lg:border-r lg:border-line lg:p-4 overflow-y-auto`}>
        <div className="flex items-center justify-between mb-3">
          <span className="eyebrow">Conversas</span>
          <button className="lg:hidden text-ink-3" onClick={() => setShowHistory(false)}>Fechar</button>
        </div>
        <button className="btn btn-ghost w-full justify-center mb-3" onClick={newConv}>+ Nova conversa</button>
        <div className="space-y-0.5">
          {convs.map((c) => (
            <button key={c.id} onClick={() => openConv(c.id)} className={`w-full text-left rounded-lg px-3 py-2 text-[13px] truncate ${c.id === convId ? "bg-card border border-line" : "hover:bg-paper-2"}`}>
              {c.title}
            </button>
          ))}
          {!convs.length && <p className="text-xs text-ink-3 px-1">Suas conversas aparecem aqui.</p>}
        </div>
      </aside>

      <section className="flex-1 flex flex-col min-w-0">
        <header className="flex items-center justify-between px-4 md:px-8 py-3 border-b border-line md:border-none">
          <div className="md:hidden"><Logo /></div>
          <div className="flex gap-2 ml-auto">
            <button className="btn btn-ghost !py-1 text-xs lg:hidden" onClick={() => setShowHistory(true)}>Histórico</button>
            {!empty && <button className="btn btn-ghost !py-1 text-xs" onClick={newConv}>Nova conversa</button>}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-4 md:px-8">
            {empty ? (
              <div className="pt-8 md:pt-20 pb-6 fade-in">
                <div className="eyebrow">{greeting()}{name ? `, ${name}` : ""}</div>
                <h1 className="display text-4xl md:text-6xl leading-[1.05] mt-3">Vamos colocar seu dinheiro para trabalhar a favor dos seus objetivos?</h1>
                {pos && (
                  <div className="flex flex-wrap gap-x-8 gap-y-2 mt-8 text-sm">
                    <div><div className="eyebrow">Saldo disponível</div><div className="num text-xl mt-1">{brl(pos.available)}</div></div>
                    <div><div className="eyebrow">Livre (fora das metas)</div><div className="num text-xl mt-1">{brl(free ?? 0)}</div></div>
                    <div><div className="eyebrow">Patrimônio líquido</div><div className="num text-xl mt-1">{brl(pos.netWorth)}</div></div>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 mt-8">
                  {SUGGESTIONS.map((s) => <button key={s} className="btn btn-ghost text-[13px]" onClick={() => send(s)}>{s}</button>)}
                </div>
                <p className="text-xs text-ink-3 mt-6">Ou registre direto: {EXAMPLES.map((e, i) => <button key={e} className="underline decoration-line underline-offset-4 hover:text-ink" onClick={() => setInput(e)}>{`"${e}"`}{i < EXAMPLES.length - 1 ? ", " : ""}</button>)}</p>
              </div>
            ) : (
              <div className="py-6 space-y-6">
                {msgs.map((m) =>
                  m.role === "user" ? (
                    <div key={m.id} className="flex justify-end fade-in">
                      <div className="bg-ink text-paper rounded-2xl rounded-br-md px-4 py-2.5 max-w-[85%] text-[15px] whitespace-pre-wrap">{m.text}</div>
                    </div>
                  ) : (
                    <div key={m.id} className="fade-in">
                      <div className="flex items-center gap-2 mb-2"><span className="h-5 w-5 rounded-md bg-ink grid place-items-center"><span className="h-1.5 w-1.5 rounded-full bg-gold" /></span><span className="eyebrow !text-ink-2">CAPITAL</span></div>
                      {m.text && <div className="text-[15px]"><Markdown text={m.text} /></div>}
                      {m.cards.length > 0 && <div className="mt-3 space-y-2">{m.cards.map((c, i) => <ChatCard key={i} card={c} />)}</div>}
                      {m.status && <div className="flex items-center gap-2 text-xs text-ink-3 mt-2"><span className="dot-pulse"><span /><span /><span /></span>{m.status}</div>}
                      {m.error && <div className="text-sm text-neg mt-2">{m.error}</div>}
                    </div>
                  ),
                )}
                <div ref={endRef} />
              </div>
            )}
          </div>
        </div>

        <div className="px-4 md:px-8 pb-4 pt-2">
          <form className="max-w-3xl mx-auto panel !rounded-2xl flex items-end gap-2 p-2 shadow-[0_1px_0_rgba(0,0,0,0.02),0_8px_30px_-12px_rgba(23,23,26,0.15)]"
            onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <button type="button" className="p-2 text-ink-3 cursor-not-allowed" title="Anexos de comprovantes: em breve" aria-label="Anexar (em breve)" disabled>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8" /></svg>
            </button>
            <textarea ref={inputRef} rows={1} value={input} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
              placeholder="Escreva um gasto, uma receita ou uma pergunta…" className="flex-1 resize-none bg-transparent outline-none py-2 text-[15px] max-h-40" autoFocus />
            <button className="btn btn-primary !rounded-xl !px-4" disabled={busy || !input.trim()} aria-label="Enviar">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
          </form>
          <p className="text-center text-[11px] text-ink-3 mt-2">O CAPITAL usa apenas os dados que você registrou. Valores calculados por código, explicados pela IA.</p>
        </div>
      </section>
    </div>
  );
}
