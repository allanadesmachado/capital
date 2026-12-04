import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import * as f from "@/lib/finance";
import type { FinanceData, Scope, Transaction } from "@/lib/types";
import { loadFinanceData } from "@/lib/data";
import type { Card } from "@/lib/cards";
import { learnRule } from "@/lib/learn";

/** Contexto de execução: cliente com a sessão do usuário (RLS) e dados carregados sob demanda. */
export class ToolContext {
  private cache: FinanceData | null = null;
  cards: Card[] = [];
  constructor(public sb: SupabaseClient, public userId: string, public conversationId: string) {}
  async data(fresh = false) {
    if (!this.cache || fresh) this.cache = await loadFinanceData(this.sb);
    return this.cache;
  }
  invalidate() {
    this.cache = null;
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD");
const scopeSchema = z.string().describe('"all" para consolidado, ou o id do ambiente (Pessoal/MAUV)');

// ------------------------------------------------------------------ definições
const txItem = z.object({
  tipo: z.enum(["income", "expense", "transfer", "investment", "card_payment", "asset_purchase"]),
  valor: z.number().positive().max(99_999_999),
  data: isoDate,
  descricao: z.string().min(1).max(200),
  categoria_id: z.string().nullable().describe("id da categoria mais específica (subcategoria quando houver); null em transferências"),
  conta_id: z.string().describe("conta de origem (ou conta que recebeu, em receitas)"),
  conta_destino_id: z.string().nullable().describe("obrigatória em transfer, investment e card_payment"),
  ambiente_id: z.string(),
  forma_pagamento: z.enum(["pix", "debit", "credit", "cash", "boleto", "transfer", "other"]).nullable(),
  parcelas: z.number().int().min(1).max(72).nullable(),
  recorrente: z.boolean(),
  recorrencia: z.enum(["weekly", "monthly", "yearly"]).nullable(),
  chave_comerciante: z.string().max(80).describe('palavra-chave estável para aprender preferências, ex.: "academia", "ifood", "almoco"'),
  confianca: z.enum(["alta", "media", "baixa"]).describe("alta = todos os dados essenciais estão claros"),
  meta_id: z.string().nullable().describe("se o dinheiro foi para uma meta"),
  bem_nome: z.string().nullable().describe("em asset_purchase: nome do bem comprado"),
});

const schemas = {
  registrar_movimentacoes: z.object({ itens: z.array(txItem).min(1).max(20), texto_original: z.string().max(1000) }),
  editar_movimentacao: z.object({
    id: z.string(),
    valor: z.number().positive().nullable(),
    data: isoDate.nullable(),
    descricao: z.string().max(200).nullable(),
    categoria_id: z.string().nullable(),
    conta_id: z.string().nullable(),
    tipo: z.enum(["income", "expense", "transfer", "investment", "card_payment", "asset_purchase"]).nullable(),
    confirmar: z.boolean().describe("true para confirmar uma movimentação pendente"),
  }),
  excluir_movimentacao: z.object({ id: z.string() }),
  consultar_movimentacoes: z.object({
    inicio: isoDate,
    fim: isoDate,
    ambiente: scopeSchema,
    tipo: z.enum(["income", "expense", "transfer", "investment", "card_payment", "asset_purchase"]).nullable(),
    categoria_id: z.string().nullable().describe("filtra pela categoria e suas subcategorias"),
    texto: z.string().nullable(),
    limite: z.number().int().min(1).max(100),
  }),
  resumo_financeiro: z.object({
    periodo: z.enum(["day", "week", "month", "quarter", "year", "custom"]),
    inicio: isoDate.nullable(),
    fim: isoDate.nullable(),
    referencia: isoDate.nullable().describe("data dentro do período desejado, ex.: um dia do mês passado"),
    ambiente: scopeSchema,
  }),
  listar_metas: z.object({ ambiente: scopeSchema }),
  criar_meta: z.object({
    nome: z.string().min(1).max(80),
    descricao: z.string().max(500).nullable(),
    categoria: z.enum(["Reserva de emergência", "Compras e bens", "Viagens", "Educação", "Imóveis", "Veículos", "Investimentos", "Construção de patrimônio", "Objetivos pessoais", "Outros"]),
    valor_alvo: z.number().positive(),
    valor_inicial: z.number().min(0),
    prazo: isoDate.nullable(),
    prioridade: z.number().int().min(1).max(5),
    importancia: z.number().int().min(1).max(5),
    aporte_mensal: z.number().min(0).nullable(),
    conta_vinculada_id: z.string().nullable(),
    sobrepoe_meta_id: z.string().nullable().describe("se esta meta representa o mesmo dinheiro de outra"),
    ambiente_id: z.string(),
  }),
  atualizar_meta: z.object({
    id: z.string(),
    nome: z.string().max(80).nullable(),
    valor_alvo: z.number().positive().nullable(),
    prazo: isoDate.nullable(),
    prioridade: z.number().int().min(1).max(5).nullable(),
    aporte_mensal: z.number().min(0).nullable(),
    status: z.enum(["active", "paused", "done"]).nullable(),
  }),
  registrar_aporte: z.object({
    meta_id: z.string(),
    valor: z.number().refine((v) => v !== 0).describe("negativo para resgate"),
    data: isoDate,
    conta_origem_id: z.string().nullable().describe("se o dinheiro saiu de uma conta para outra (ex.: corrente -> investimentos)"),
    conta_destino_id: z.string().nullable(),
    nota: z.string().max(200).nullable(),
  }),
  simular_meta: z.object({
    valor_alvo: z.number().positive(),
    valor_inicial: z.number().min(0),
    aporte_mensal: z.number().min(0),
    prazo_meses: z.number().int().min(1).max(600).nullable(),
    rendimento_mensal: z.number().min(0).max(0.05).nullable().describe("ex.: 0.008 = 0,8% ao mês; null usa os cenários padrão"),
    meta_id: z.string().nullable(),
  }),
  distribuir_aportes: z.object({ ambiente: scopeSchema, capacidade_extra: z.number().describe("valor a somar à capacidade atual para simular, ex.: 500; use 0 normalmente") }),
  analisar_compra: z.object({
    descricao: z.string().max(120),
    valor: z.number().positive(),
    parcelas: z.number().int().min(1).max(72),
    essencial: z.boolean(),
    ambiente: scopeSchema,
  }),
  atualizar_perfil: z.object({
    renda_mensal_estimada: z.number().min(0).nullable(),
    gasto_mensal_estimado: z.number().min(0).nullable(),
    meses_reserva: z.number().int().min(1).max(24).nullable(),
    nome: z.string().max(60).nullable(),
  }),
} as const;

export type ToolName = keyof typeof schemas;

const descriptions: Record<ToolName, string> = {
  registrar_movimentacoes:
    "Grava uma ou mais movimentações no banco. Use quando o usuário relatar um gasto, recebimento, transferência, aporte, pagamento de fatura ou compra de bem. Não use se faltar o valor. Movimentações com confiança diferente de 'alta' ou acima do limite do usuário ficam pendentes até ele confirmar no card.",
  editar_movimentacao: "Altera uma movimentação existente (valor, data, descrição, categoria, conta, tipo) ou confirma uma pendente. Mudar a categoria ensina a preferência para o futuro. Campos null não mudam.",
  excluir_movimentacao: "Exclui uma movimentação. Só use depois de o usuário pedir claramente.",
  consultar_movimentacoes: "Lista movimentações reais de um período com filtros. Use para perguntas sobre gastos específicos ou para achar o id de uma movimentação.",
  resumo_financeiro:
    "Calcula, a partir dos dados reais, receitas, despesas, resultado, taxa de poupança, despesas por categoria, comparação com o período anterior, saldo disponível, reservado em metas, livre, investido, dívidas, patrimônio líquido e capacidade mensal de poupança.",
  listar_metas: "Lista as metas com acumulado, restante, progresso, aporte mensal e semanal necessário, % da renda, status, prazo no ritmo atual e a distribuição recomendada da capacidade real.",
  criar_meta: "Cria uma meta financeira. Antes, confira com listar_metas se já não existe uma parecida.",
  atualizar_meta: "Atualiza uma meta (nome, alvo, prazo, prioridade, aporte mensal planejado, status). Campos null não mudam.",
  registrar_aporte: "Registra um aporte (ou resgate) em uma meta. Se informar conta de origem e destino diferentes, também grava o movimento entre contas.",
  simular_meta: "Simula quanto tempo leva para atingir um valor, com cenários conservador, realista e otimista, e o aporte necessário para um prazo.",
  distribuir_aportes: "Distribui a capacidade mensal real entre as metas ativas por prioridade e prazo, mostrando o que falta. Use capacidade_extra para simular 'se eu guardar mais X'.",
  analisar_compra: "Analisa se uma compra cabe agora: dinheiro livre, reserva de emergência, impacto nas metas e na capacidade mensal, à vista ou parcelado.",
  atualizar_perfil: "Salva renda e gasto mensais estimados (usados só enquanto não há histórico), meses de reserva de emergência desejados e o nome do usuário.",
};

/** Converte zod para JSON Schema aceito pela API (strict: todos os campos obrigatórios). */
export function toolDefinitions() {
  return (Object.keys(schemas) as ToolName[]).map((name) => {
    const json = z.toJSONSchema(schemas[name], { target: "draft-7" }) as Record<string, unknown>;
    delete json.$schema;
    return { name, description: descriptions[name], input_schema: json as { type: "object"; [k: string]: unknown } };
  });
}

// ------------------------------------------------------------------ helpers
function txView(t: Transaction, d: FinanceData) {
  const cats = f.indexBy(d.categories);
  const accs = f.indexBy(d.accounts);
  return {
    id: t.id,
    tipo: t.kind,
    status: t.status,
    valor: t.amount,
    data: t.occurred_on,
    descricao: t.description,
    categoria: t.category_id ? f.categoryLabel(t.category_id, cats) : null,
    conta: accs.get(t.account_id)?.name,
    conta_destino: t.to_account_id ? accs.get(t.to_account_id)?.name : null,
    ambiente: d.entities.find((e) => e.id === t.entity_id)?.name,
  };
}

function txCard(t: Transaction, d: FinanceData): Card {
  const v = txView(t, d);
  return {
    type: "transaction",
    id: t.id,
    kind: t.kind,
    status: t.status,
    amount: t.amount,
    date: t.occurred_on,
    description: t.description,
    categoryId: t.category_id,
    categoryLabel: v.categoria ?? null,
    account: v.conta ?? "",
    toAccount: v.conta_destino ?? null,
    entity: v.ambiente ?? "",
  };
}

function scopeName(scope: Scope, d: FinanceData) {
  return scope === "all" ? "Consolidado" : d.entities.find((e) => e.id === scope)?.name ?? "?";
}

function checkScope(scope: Scope, d: FinanceData): Scope {
  if (scope === "all") return "all";
  if (!d.entities.some((e) => e.id === scope)) throw new Error("Ambiente inválido");
  return scope;
}

const KIND_FOR_CATEGORY: Record<string, string[]> = {
  income: ["income"],
  expense: ["expense", "liability"],
  investment: ["asset"],
  asset_purchase: ["asset"],
  transfer: ["income", "expense"],
  card_payment: [],
};

// ------------------------------------------------------------------ execução
export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<unknown> {
  if (!(name in schemas)) throw new Error(`Ferramenta desconhecida: ${name}`);
  const input = schemas[name as ToolName].parse(rawInput);
  const sb = ctx.sb;

  switch (name as ToolName) {
    case "registrar_movimentacoes": {
      const i = input as z.infer<typeof schemas.registrar_movimentacoes>;
      const d = await ctx.data();
      const threshold = d.profile?.confirm_threshold ?? 1000;
      const cats = f.indexBy(d.categories);
      const results = [];
      for (const it of i.itens) {
        const acc = d.accounts.find((a) => a.id === it.conta_id);
        if (!acc) { results.push({ erro: "Conta não encontrada", item: it.descricao }); continue; }
        const needsDest = ["transfer", "investment", "card_payment"].includes(it.tipo);
        if (needsDest && !d.accounts.some((a) => a.id === it.conta_destino_id && a.id !== it.conta_id)) {
          results.push({ erro: "Conta de destino obrigatória e diferente da origem", item: it.descricao });
          continue;
        }
        // Preferência aprendida tem prioridade sobre o palpite do modelo
        const key = f.normalizeKey(it.chave_comerciante || it.descricao);
        const rule = d.rules.find((r) => r.pattern === key);
        let categoryId = it.categoria_id && cats.has(it.categoria_id) ? it.categoria_id : null;
        let learned = false;
        if (rule && cats.has(rule.category_id) && KIND_FOR_CATEGORY[it.tipo]?.includes(cats.get(rule.category_id)!.kind)) {
          learned = rule.category_id !== categoryId;
          categoryId = rule.category_id;
        }
        let assetId: string | null = null;
        if (it.tipo === "asset_purchase") {
          const { data: asset, error } = await sb.from("assets").insert({
            entity_id: it.ambiente_id, name: it.bem_nome || it.descricao, value: it.valor, acquired_on: it.data,
            type: "other",
          }).select("id").single();
          if (error) { results.push({ erro: error.message, item: it.descricao }); continue; }
          assetId = asset.id;
        }
        const pending = it.confianca !== "alta" || it.valor >= threshold;
        const { data: row, error } = await sb.from("transactions").insert({
          entity_id: it.ambiente_id,
          kind: it.tipo,
          status: pending ? "pending" : "confirmed",
          amount: it.valor,
          occurred_on: it.data,
          description: it.descricao,
          category_id: categoryId,
          account_id: it.conta_id,
          to_account_id: needsDest ? it.conta_destino_id : null,
          asset_id: assetId,
          goal_id: it.meta_id,
          payment_method: it.forma_pagamento,
          installments: it.parcelas,
          is_recurring: it.recorrente,
          recurrence: it.recorrente ? it.recorrencia : null,
          merchant_key: key || null,
          source: "chat",
          raw_text: i.texto_original,
        }).select("*").single();
        if (error) { results.push({ erro: error.message, item: it.descricao }); continue; }
        const tx = { ...row, amount: Number(row.amount) } as Transaction;
        d.transactions.unshift(tx);
        if (it.meta_id && it.tipo !== "expense") {
          await sb.from("goal_contributions").insert({ goal_id: it.meta_id, amount: it.valor, occurred_on: it.data, transaction_id: tx.id });
        }
        ctx.cards.push(txCard(tx, d));
        results.push({
          salvo: true,
          ...txView(tx, d),
          pendente_de_confirmacao: pending,
          categoria_por_preferencia_aprendida: learned,
        });
      }
      ctx.invalidate();
      return { resultados: results, observacao: "Itens com salvo:true foram gravados. Pendentes não entram nos cálculos até o usuário confirmar no card." };
    }

    case "editar_movimentacao": {
      const i = input as z.infer<typeof schemas.editar_movimentacao>;
      const d = await ctx.data();
      const old = d.transactions.find((t) => t.id === i.id);
      if (!old) throw new Error("Movimentação não encontrada");
      const patch: Record<string, unknown> = {};
      if (i.valor != null) patch.amount = i.valor;
      if (i.data) patch.occurred_on = i.data;
      if (i.descricao) patch.description = i.descricao;
      if (i.categoria_id) patch.category_id = i.categoria_id;
      if (i.conta_id) patch.account_id = i.conta_id;
      if (i.tipo) patch.kind = i.tipo;
      if (i.confirmar) patch.status = "confirmed";
      const { data: row, error } = await sb.from("transactions").update(patch).eq("id", i.id).select("*").single();
      if (error) throw new Error(error.message);
      let aprendeu = false;
      if (i.categoria_id && i.categoria_id !== old.category_id) aprendeu = await learnRule(sb, old.merchant_key || old.description, i.categoria_id, old.entity_id);
      ctx.invalidate();
      const fresh = await ctx.data();
      const tx = { ...row, amount: Number(row.amount) } as Transaction;
      ctx.cards.push(txCard(tx, fresh));
      return { salvo: true, movimentacao: txView(tx, fresh), preferencia_aprendida: aprendeu };
    }

    case "excluir_movimentacao": {
      const i = input as z.infer<typeof schemas.excluir_movimentacao>;
      const { error, count } = await sb.from("transactions").update({ deleted_at: new Date().toISOString() }, { count: "exact" }).eq("id", i.id);
      if (error) throw new Error(error.message);
      ctx.invalidate();
      return { excluida: (count ?? 0) > 0 };
    }

    case "consultar_movimentacoes": {
      const i = input as z.infer<typeof schemas.consultar_movimentacoes>;
      const d = await ctx.data();
      const scope = checkScope(i.ambiente, d);
      const catIds = i.categoria_id ? new Set([i.categoria_id, ...d.categories.filter((c) => c.parent_id === i.categoria_id).map((c) => c.id)]) : null;
      const q = i.texto ? f.normalizeKey(i.texto) : null;
      const list = d.transactions.filter((t) =>
        t.occurred_on >= i.inicio && t.occurred_on <= i.fim &&
        (scope === "all" || t.entity_id === scope) &&
        (!i.tipo || t.kind === i.tipo) &&
        (!catIds || (t.category_id && catIds.has(t.category_id))) &&
        (!q || f.normalizeKey(t.description).includes(q)));
      const total = list.filter((t) => t.status === "confirmed").reduce((a, t) => a + t.amount, 0);
      return { quantidade: list.length, total_confirmado: f.round2(total), movimentacoes: list.slice(0, i.limite).map((t) => txView(t, d)) };
    }

    case "resumo_financeiro": {
      const i = input as z.infer<typeof schemas.resumo_financeiro>;
      const d = await ctx.data();
      const scope = checkScope(i.ambiente, d);
      const ref = i.referencia ? f.parseISO(i.referencia) : new Date();
      let range, prev;
      if (i.periodo === "custom") {
        if (!i.inicio || !i.fim) throw new Error("Período personalizado precisa de inicio e fim");
        range = { start: f.parseISO(i.inicio), end: f.parseISO(i.fim) };
        const len = range.end.getTime() - range.start.getTime();
        prev = { start: new Date(range.start.getTime() - len - 86400000), end: new Date(range.start.getTime() - 86400000) };
      } else {
        range = f.periodRange(i.periodo, ref);
        prev = f.previousRange(i.periodo, ref);
      }
      const cur = f.summarize(d, scope, range.start, range.end);
      const before = f.summarize(d, scope, prev.start, prev.end);
      const pos = f.position(d, scope);
      const reserved = f.reservedInGoals(d, scope);
      const cap = f.capacity(d, scope);
      const today = new Date();
      const isCurrentMonth = i.periodo === "month" && f.monthKey(ref) === f.monthKey(today);
      const pendentes = d.transactions.filter((t) => t.status === "pending").length;
      ctx.cards.push({ type: "summary", scope: scopeName(scope, d), period: cur, previous: before, position: pos, reserved, free: f.round2(pos.available - reserved) });
      return {
        ambiente: scopeName(scope, d),
        periodo: { inicio: cur.start, fim: cur.end },
        receitas: cur.income,
        despesas: cur.expense,
        resultado: cur.result,
        taxa_poupanca: cur.savingsRate,
        aportes_investimentos_no_periodo: cur.invested,
        despesas_por_categoria: cur.expensesByCategory.slice(0, 12).map((c) => ({ categoria: c.name, id: c.categoryId, total: c.total, participacao: Math.round(c.share * 1000) / 10 })),
        receitas_por_categoria: cur.incomeByCategory.slice(0, 8).map((c) => ({ categoria: c.name, total: c.total })),
        periodo_anterior: { inicio: before.start, fim: before.end, receitas: before.income, despesas: before.expense, resultado: before.result,
          despesas_por_categoria: before.expensesByCategory.slice(0, 12).map((c) => ({ categoria: c.name, total: c.total })) },
        posicao_hoje: {
          saldo_disponivel: pos.available,
          reservado_em_metas: reserved,
          livre_de_fato: f.round2(pos.available - reserved),
          investido: pos.invested,
          faturas_em_aberto: pos.cardDebt,
          outros_bens: pos.otherAssets,
          outras_dividas: pos.otherLiabilities,
          patrimonio_liquido: pos.netWorth,
        },
        capacidade_mensal: cap,
        dias_restantes_no_mes: isCurrentMonth ? f.endOfMonth(today).getDate() - today.getDate() : null,
        movimentacoes_pendentes_de_confirmacao: pendentes,
      };
    }

    case "listar_metas": {
      const i = input as z.infer<typeof schemas.listar_metas>;
      const d = await ctx.data();
      const scope = checkScope(i.ambiente, d);
      const ov = f.goalsOverview(d, scope);
      const cap = f.capacity(d, scope);
      const plan = f.allocate(ov.metrics, cap.monthly);
      ctx.cards.push({ type: "goals", metrics: ov.metrics.map(goalCardData), overview: { totalTarget: ov.totalTarget, totalAccumulated: ov.totalAccumulated, totalRemaining: ov.totalRemaining, overlapsNote: ov.overlapsNote } });
      return {
        metas: ov.metrics.map((m) => ({
          id: m.goal.id, nome: m.goal.name, categoria: m.goal.category, alvo: m.goal.target_amount, acumulado: m.accumulated, falta: m.remaining,
          progresso_pct: Math.round(m.progress * 1000) / 10, prazo: m.goal.target_date, meses_restantes: m.monthsLeft,
          aporte_mensal_necessario: m.requiredMonthly, aporte_semanal_necessario: m.requiredWeekly,
          pct_da_renda: m.shareOfIncome != null ? Math.round(m.shareOfIncome * 1000) / 10 : null,
          ritmo_atual: m.pace, base_do_ritmo: m.paceBasis, meses_no_ritmo_atual: m.monthsAtPace, previsao_no_ritmo_atual: m.etaAtPace,
          status: m.health, atraso_em_reais: m.behindBy, prioridade: m.goal.priority, importancia: m.goal.importance,
          aportado_este_mes: m.contributedThisMonth, sobrepoe_meta_id: m.goal.overlaps_goal_id, status_cadastro: m.goal.status,
        })),
        consolidado: { total_alvo: ov.totalTarget, total_acumulado: ov.totalAccumulated, total_falta: ov.totalRemaining, aportes_no_mes: ov.contributedThisMonth,
          concluidas: ov.completed, aporte_mensal_total_necessario: ov.totalRequiredMonthly, aviso_sobreposicao: ov.overlapsNote },
        capacidade_mensal: cap,
        distribuicao_recomendada: plan,
      };
    }

    case "criar_meta": {
      const i = input as z.infer<typeof schemas.criar_meta>;
      const { data: row, error } = await sb.from("goals").insert({
        entity_id: i.ambiente_id, name: i.nome, description: i.descricao, category: i.categoria, target_amount: i.valor_alvo,
        initial_amount: i.valor_inicial, target_date: i.prazo, priority: i.prioridade, importance: i.importancia, monthly_plan: i.aporte_mensal,
        linked_account_id: i.conta_vinculada_id, overlaps_goal_id: i.sobrepoe_meta_id,
      }).select("*").single();
      if (error) throw new Error(error.message);
      ctx.invalidate();
      const d = await ctx.data();
      const goal = d.goals.find((g) => g.id === row.id)!;
      const m = f.goalMetrics(goal, d, f.capacity(d, goal.entity_id));
      ctx.cards.push({ type: "goals", metrics: [goalCardData(m)], overview: null });
      return { salvo: true, meta: { id: row.id, nome: row.name }, aporte_mensal_necessario: m.requiredMonthly, aporte_semanal_necessario: m.requiredWeekly, pct_da_renda: m.shareOfIncome };
    }

    case "atualizar_meta": {
      const i = input as z.infer<typeof schemas.atualizar_meta>;
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (i.nome) patch.name = i.nome;
      if (i.valor_alvo != null) patch.target_amount = i.valor_alvo;
      if (i.prazo) patch.target_date = i.prazo;
      if (i.prioridade != null) patch.priority = i.prioridade;
      if (i.aporte_mensal != null) patch.monthly_plan = i.aporte_mensal;
      if (i.status) { patch.status = i.status; patch.completed_at = i.status === "done" ? new Date().toISOString() : null; }
      const { error } = await sb.from("goals").update(patch).eq("id", i.id);
      if (error) throw new Error(error.message);
      ctx.invalidate();
      const d = await ctx.data();
      const goal = d.goals.find((g) => g.id === i.id);
      if (!goal) throw new Error("Meta não encontrada");
      const m = f.goalMetrics(goal, d, f.capacity(d, goal.entity_id));
      ctx.cards.push({ type: "goals", metrics: [goalCardData(m)], overview: null });
      return { salvo: true, meta: goalCardData(m) };
    }

    case "registrar_aporte": {
      const i = input as z.infer<typeof schemas.registrar_aporte>;
      const d = await ctx.data();
      const goal = d.goals.find((g) => g.id === i.meta_id);
      if (!goal) throw new Error("Meta não encontrada");
      let txId: string | null = null;
      if (i.conta_origem_id && i.conta_destino_id && i.conta_origem_id !== i.conta_destino_id && i.valor > 0) {
        const dest = d.accounts.find((a) => a.id === i.conta_destino_id);
        const { data: tx, error } = await sb.from("transactions").insert({
          entity_id: goal.entity_id, kind: dest?.type === "investment" ? "investment" : "transfer", amount: i.valor, occurred_on: i.data,
          description: `Aporte: ${goal.name}`, account_id: i.conta_origem_id, to_account_id: i.conta_destino_id, goal_id: goal.id, source: "chat",
        }).select("*").single();
        if (error) throw new Error(error.message);
        txId = tx.id;
      }
      const { error } = await sb.from("goal_contributions").insert({ goal_id: goal.id, amount: i.valor, occurred_on: i.data, transaction_id: txId, note: i.nota });
      if (error) throw new Error(error.message);
      ctx.invalidate();
      const fresh = await ctx.data();
      const m = f.goalMetrics(fresh.goals.find((g) => g.id === goal.id)!, fresh, f.capacity(fresh, goal.entity_id));
      ctx.cards.push({ type: "goals", metrics: [goalCardData(m)], overview: null });
      return { salvo: true, movimento_entre_contas_registrado: !!txId, meta: goalCardData(m) };
    }

    case "simular_meta": {
      const i = input as z.infer<typeof schemas.simular_meta>;
      const base = { target: i.valor_alvo, initial: i.valor_inicial, monthly: i.aporte_mensal };
      const sc = i.rendimento_mensal != null
        ? [{ key: "realista" as const, label: "Personalizado", rateMonthly: i.rendimento_mensal, contributionFactor: 1,
            assumptions: `Rendimento de ${(i.rendimento_mensal * 100).toFixed(2)}% ao mês (hipótese).`, result: f.simulate({ ...base, rateMonthly: i.rendimento_mensal }) }]
        : f.scenarios(base);
      const semRendimento = f.simulate({ ...base, rateMonthly: 0 });
      const necessario = i.prazo_meses
        ? { sem_rendimento: f.requiredMonthlyFor(i.valor_alvo, i.valor_inicial, i.prazo_meses, 0), realista: f.requiredMonthlyFor(i.valor_alvo, i.valor_inicial, i.prazo_meses, f.DEFAULT_SCENARIOS.realista.rateMonthly) }
        : null;
      ctx.cards.push({ type: "simulation", input: base, months: i.prazo_meses, scenarios: sc.map((s) => ({ label: s.label, assumptions: s.assumptions, months: s.result.months, series: s.result.series.filter((_, k) => k % Math.max(1, Math.ceil(s.result.series.length / 40)) === 0) })), required: necessario });
      return {
        sem_rendimento_meses: semRendimento.months,
        cenarios: sc.map((s) => ({ cenario: s.label, premissas: s.assumptions, meses: s.result.months, total_aportado: s.result.totalContributed, rendimento_estimado: s.result.totalYield })),
        aporte_necessario_para_o_prazo: necessario,
        aviso: "Rendimentos são hipóteses, não promessa.",
      };
    }

    case "distribuir_aportes": {
      const i = input as z.infer<typeof schemas.distribuir_aportes>;
      const d = await ctx.data();
      const scope = checkScope(i.ambiente, d);
      const cap = f.capacity(d, scope);
      const ov = f.goalsOverview(d, scope);
      const plan = f.allocate(ov.metrics, cap.monthly + i.capacidade_extra);
      const etas = plan.allocations.map((a) => {
        const m = ov.metrics.find((x) => x.goal.id === a.goalId)!;
        return { meta: a.name, meses_com_esse_aporte: a.allocated > 0 ? Math.ceil(m.remaining / a.allocated) : null, meses_no_ritmo_atual: m.monthsAtPace };
      });
      ctx.cards.push({ type: "allocation", plan, basis: cap.note });
      return { capacidade_base: cap, capacidade_simulada: cap.monthly + i.capacidade_extra, plano: plan, prazos: etas };
    }

    case "analisar_compra": {
      const i = input as z.infer<typeof schemas.analisar_compra>;
      const d = await ctx.data();
      const scope = checkScope(i.ambiente, d);
      const a = f.affordability(d, scope, i.valor, i.parcelas, i.essencial);
      ctx.cards.push({ type: "affordability", description: i.descricao, result: a });
      return { ...a, observacao: "Valores calculados com os dados reais. Explique os motivos e cenários; a decisão é do usuário." };
    }

    case "atualizar_perfil": {
      const i = input as z.infer<typeof schemas.atualizar_perfil>;
      const patch: Record<string, unknown> = {};
      if (i.renda_mensal_estimada != null) patch.monthly_income_estimate = i.renda_mensal_estimada;
      if (i.gasto_mensal_estimado != null) patch.monthly_expense_estimate = i.gasto_mensal_estimado;
      if (i.meses_reserva != null) patch.emergency_months = i.meses_reserva;
      if (i.nome) patch.display_name = i.nome;
      const { error } = await sb.from("profiles").update(patch).eq("id", ctx.userId);
      if (error) throw new Error(error.message);
      ctx.invalidate();
      return { salvo: true };
    }
  }
}

function goalCardData(m: f.GoalMetrics) {
  return {
    id: m.goal.id, name: m.goal.name, category: m.goal.category, target: m.goal.target_amount, accumulated: m.accumulated,
    remaining: m.remaining, progress: m.progress, targetDate: m.goal.target_date, requiredMonthly: m.requiredMonthly,
    health: m.health, priority: m.goal.priority, etaAtPace: m.etaAtPace,
  };
}

