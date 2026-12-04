import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { supabaseServer } from "@/lib/supabase/server";
import { ToolContext, runTool, toolDefinitions } from "@/lib/ai/tools";
import { STATIC_SYSTEM, dynamicContext } from "@/lib/ai/prompt";
import type { StoredMessageContent } from "@/lib/cards";
import { handleOffline } from "@/lib/offline";

export const maxDuration = 60;

const MODEL = process.env.CAPITAL_MODEL || "claude-opus-5-5";
const EFFORT = (process.env.CAPITAL_EFFORT || "low") as "low" | "medium" | "high";
// Fallback do servidor em caso de recusa: disponível nos modelos Opus 5.5 / Sonnet 5.5 / Fable.
const SUPPORTS_FALLBACK = /^claude-(opus-5-5|sonnet-5-5|fable-5)/.test(MODEL);
const MAX_ITERATIONS = 8;
const HISTORY_MESSAGES = 20;

const Body = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.string().uuid().nullable(),
});

type Event =
  | { type: "conversation"; id: string }
  | { type: "text"; delta: string }
  | { type: "status"; label: string }
  | { type: "card"; card: unknown }
  | { type: "error"; message: string }
  | { type: "done" };

const TOOL_STATUS: Record<string, string> = {
  registrar_movimentacoes: "Registrando…",
  editar_movimentacao: "Atualizando…",
  excluir_movimentacao: "Excluindo…",
  consultar_movimentacoes: "Consultando movimentações…",
  resumo_financeiro: "Calculando seus números…",
  listar_metas: "Analisando metas…",
  criar_meta: "Criando meta…",
  atualizar_meta: "Atualizando meta…",
  registrar_aporte: "Registrando aporte…",
  simular_meta: "Simulando cenários…",
  distribuir_aportes: "Distribuindo aportes…",
  analisar_compra: "Analisando a compra…",
  atualizar_perfil: "Salvando preferências…",
};

export async function POST(req: Request) {
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return Response.json({ error: "Não autenticado" }, { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Mensagem inválida" }, { status: 400 });
  const { message } = parsed.data;

  // Conversa (cria se for nova)
  let conversationId = parsed.data.conversationId;
  if (!conversationId) {
    const { data, error } = await sb.from("conversations").insert({ title: message.slice(0, 60) }).select("id").single();
    if (error) return Response.json({ error: error.message }, { status: 500 });
    conversationId = data.id as string;
  }

  // Histórico salvo no banco (memória entre conversas vem das ferramentas, não daqui)
  const { data: past } = await sb
    .from("messages")
    .select("role, content")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_MESSAGES);
  const history: Anthropic.Beta.BetaMessageParam[] = [];
  const rows = (past ?? []).reverse();
  while (rows.length && rows[0].role !== "user") rows.shift();
  for (const r of rows) {
    const c = r.content as StoredMessageContent;
    if (r.role === "user") history.push({ role: "user", content: c.text });
    else if (c.api?.length) history.push(...(c.api as Anthropic.Beta.BetaMessageParam[]));
    else history.push({ role: "assistant", content: c.text || "(sem resposta)" });
  }

  await sb.from("messages").insert({ conversation_id: conversationId, role: "user", content: { text: message } });

  const ctx = new ToolContext(sb, auth.user.id, conversationId);

  // Sem chave da API: modo por regras, sem IA
  if (!process.env.ANTHROPIC_API_KEY) {
    const lines: string[] = [JSON.stringify({ type: "conversation", id: conversationId })];
    let text: string;
    try {
      text = (await handleOffline(message, ctx, new Date())).text;
    } catch (err) {
      console.error("offline error", err);
      text = "Não consegui processar essa mensagem. Tente registrar em Movimentações → Nova.";
    }
    lines.push(JSON.stringify({ type: "text", delta: text }));
    for (const card of ctx.cards) lines.push(JSON.stringify({ type: "card", card }));
    lines.push(JSON.stringify({ type: "done" }));
    await sb.from("messages").insert({ conversation_id: conversationId, role: "assistant", content: { text, cards: ctx.cards } satisfies StoredMessageContent });
    await sb.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
    return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
  }
  const client = new Anthropic();
  const tools = toolDefinitions().map((t) => ({ ...t, eager_input_streaming: true }));

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: Event) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      send({ type: "conversation", id: conversationId! });

      const turn: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: message }];
      let finalText = "";
      let sentCards = 0;
      try {
        for (let i = 0; i < MAX_ITERATIONS; i++) {
          const params = {
            model: MODEL,
            max_tokens: 16000,
            thinking: { type: "adaptive" as const },
            output_config: { effort: EFFORT },
            cache_control: { type: "ephemeral" as const },
            system: [
              { type: "text" as const, text: STATIC_SYSTEM, cache_control: { type: "ephemeral" as const } },
              { type: "text" as const, text: dynamicContext(await ctx.data(), new Date()) },
            ],
            tools,
            messages: [...history, ...turn],
            ...(SUPPORTS_FALLBACK ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
          };
          const s = client.beta.messages.stream(params as Anthropic.Beta.Messages.MessageCreateParamsStreaming);
          s.on("text", (delta) => {
            finalText += delta;
            send({ type: "text", delta });
          });
          const msg = await s.finalMessage();
          turn.push({ role: "assistant", content: msg.content as Anthropic.Beta.BetaContentBlockParam[] });

          if (msg.stop_reason === "refusal") {
            const note = "\n\nNão consegui responder a isso. Pode reformular?";
            finalText += note;
            send({ type: "text", delta: note });
            break;
          }
          if (msg.stop_reason === "pause_turn") continue;
          if (msg.stop_reason !== "tool_use") break;

          const uses = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
          const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
          for (const u of uses) {
            send({ type: "status", label: TOOL_STATUS[u.name] ?? "Trabalhando…" });
            try {
              const out = await runTool(u.name, u.input, ctx);
              results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out) });
            } catch (err) {
              const m = err instanceof z.ZodError ? `Entrada inválida: ${err.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}` : (err as Error).message;
              results.push({ type: "tool_result", tool_use_id: u.id, content: `Erro: ${m}`, is_error: true });
            }
          }
          while (sentCards < ctx.cards.length) send({ type: "card", card: ctx.cards[sentCards++] });
          if (finalText && !finalText.endsWith("\n")) {
            finalText += "\n\n";
            send({ type: "text", delta: "\n\n" });
          }
          turn.push({ role: "user", content: results });
        }

        const content: StoredMessageContent = { text: finalText.trim(), cards: ctx.cards, api: turn.slice(1) };
        await sb.from("messages").insert({ conversation_id: conversationId, role: "assistant", content });
        await sb.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
        send({ type: "done" });
      } catch (err) {
        console.error("chat error", err);
        const m =
          err instanceof Anthropic.AuthenticationError ? "Chave da API do Claude inválida."
          : err instanceof Anthropic.RateLimitError ? "Limite de uso da IA atingido. Tente de novo em instantes."
          : err instanceof Anthropic.APIError ? `Erro da IA (${err.status}).`
          : "Não consegui concluir. Nada foi salvo além do que aparece nos cards.";
        // Guarda o que foi feito até aqui, para o histórico não ficar quebrado
        const content: StoredMessageContent = { text: (finalText + `\n\n_${m}_`).trim(), cards: ctx.cards };
        await sb.from("messages").insert({ conversation_id: conversationId, role: "assistant", content });
        send({ type: "error", message: m });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
