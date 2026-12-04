import "server-only";
import { normalizeKey, toISO, addDays } from "@/lib/finance";
import type { FinanceData, TxKind } from "@/lib/types";
import { runTool, type ToolContext } from "@/lib/ai/tools";
import { parseAmount } from "@/lib/parse";

/**
 * Modo sem IA: entende frases simples por regras, sem chamar nenhum modelo.
 * Registra movimentações ("Gastei R$ 32 no almoço") e responde a consultas básicas.
 * Tudo o que não for claro fica pendente para o usuário confirmar no card.
 */

// palavra-chave (sem acento) -> [subcategoria ou categoria, rótulo para a descrição]
const EXPENSE_WORDS: [RegExp, string, string][] = [
  [/\b(almoco|jantar|restaurante|marmita)\b/, "Restaurantes", "Refeição"],
  [/\b(ifood|delivery|rappi)\b/, "Delivery", "Delivery"],
  [/\b(lanche|lanchonete|salgado)\b/, "Lanches", "Lanche"],
  [/\b(cafe|cafeteria)\b/, "Café", "Café"],
  [/\b(mercado|supermercado)\b/, "Supermercado", "Mercado"],
  [/\b(padaria|pao)\b/, "Padaria", "Padaria"],
  [/\b(feira|hortifruti)\b/, "Feira", "Feira"],
  [/\b(uber|99|taxi)\b/, "App de transporte", "Transporte por app"],
  [/\b(gasolina|combustivel|etanol|posto)\b/, "Combustível", "Combustível"],
  [/\b(onibus|metro|trem|passagem de onibus)\b/, "Transporte público", "Transporte público"],
  [/\b(estacionamento)\b/, "Estacionamento", "Estacionamento"],
  [/\b(academia|crossfit|pilates)\b/, "Academia", "Academia"],
  [/\b(terapia|psicologo|psicologa)\b/, "Terapia", "Terapia"],
  [/\b(farmacia|remedio)\b/, "Farmácia", "Farmácia"],
  [/\b(consulta|medico|medica|dentista)\b/, "Consultas", "Consulta"],
  [/\b(exame)\b/, "Exames", "Exame"],
  [/\b(plano de saude)\b/, "Plano de saúde", "Plano de saúde"],
  [/\b(aluguel)\b/, "Aluguel", "Aluguel"],
  [/\b(condominio)\b/, "Condomínio", "Condomínio"],
  [/\b(luz|energia)\b/, "Energia", "Energia"],
  [/\b(agua)\b/, "Água", "Água"],
  [/\b(internet|wifi)\b/, "Internet", "Internet"],
  [/\b(netflix|spotify|streaming|disney|prime video|hbo)\b/, "Streaming", "Streaming"],
  [/\b(assinatura)\b/, "Apps", "Assinatura"],
  [/\b(curso|aula)\b/, "Cursos", "Curso"],
  [/\b(livro|livros)\b/, "Livros", "Livro"],
  [/\b(faculdade|mensalidade)\b/, "Faculdade", "Faculdade"],
  [/\b(cinema|show|teatro)\b/, "Cinema e shows", "Cinema e shows"],
  [/\b(bar|cerveja|balada)\b/, "Bares", "Bar"],
  [/\b(passagem|voo|aerea)\b/, "Passagens", "Passagem"],
  [/\b(hotel|hospedagem|airbnb|pousada)\b/, "Hospedagem", "Hospedagem"],
  [/\b(presente)\b/, "Presentes", "Presente"],
  [/\b(doacao)\b/, "Doações", "Doação"],
  [/\b(cabelo|salao|barbeiro|barbearia)\b/, "Cabelo", "Cabelo"],
  [/\b(cosmetico|maquiagem|perfume)\b/, "Cosméticos", "Cosméticos"],
  [/\b(roupa|roupas|camisa|calca|vestido)\b/, "Roupas", "Roupas"],
  [/\b(sapato|tenis|calcado)\b/, "Calçados", "Calçados"],
  [/\b(eletronico|celular|fone|notebook)\b/, "Eletrônicos", "Eletrônicos"],
];

const INCOME_WORDS: [RegExp, string, string][] = [
  [/\b(salario)\b/, "Salário", "Salário"],
  [/\b(pro labore|prolabore)\b/, "Pró-labore", "Pró-labore"],
  [/\b(freela|freelancer|freelance|trabalho|servico|job)\b/, "Serviços e freelas", "Freela"],
  [/\b(mauv)\b/, "Clientes MAUV", "Cliente MAUV"],
  [/\b(rendimento|rendimentos|juros|dividendo|dividendos)\b/, "Rendimentos", "Rendimentos"],
  [/\b(produto digital|ebook|curso vendido|hotmart)\b/, "Produtos digitais", "Produto digital"],
];

function parseDate(n: string, now: Date) {
  if (/\banteontem\b/.test(n)) return toISO(addDays(now, -2));
  if (/\bontem\b/.test(n)) return toISO(addDays(now, -1));
  const m = n.match(/\bdia (\d{1,2})\b/);
  if (m) {
    const d = new Date(now.getFullYear(), now.getMonth(), Number(m[1]));
    if (d > now) d.setMonth(d.getMonth() - 1);
    return toISO(d);
  }
  return toISO(now);
}

export interface OfflineReply {
  text: string;
}

export async function handleOffline(message: string, ctx: ToolContext, now: Date): Promise<OfflineReply> {
  const d = await ctx.data();
  const n = normalizeKey(message) + " ";
  const raw = message.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const personal = d.entities.find((e) => e.kind === "personal")!;
  const business = d.entities.find((e) => e.kind === "business");

  // ---------- consultas simples
  const isQuestion = /\?$/.test(message.trim()) || /^(quanto|como|quais|qual|o que|me mostra|mostrar|resumo)/.test(n);
  if (isQuestion) {
    if (/\bmeta|metas|objetivo/.test(n)) {
      await runTool("listar_metas", { ambiente: "all" }, ctx);
      return { text: "Aqui estão suas metas, com os valores calculados a partir do que você registrou." };
    }
    const periodo = /\bhoje\b/.test(n) ? "day" : /\bsemana\b/.test(n) ? "week" : /\bano\b/.test(n) ? "year" : "month";
    const passado = /\bmes passado\b/.test(n);
    const ref = passado ? toISO(new Date(now.getFullYear(), now.getMonth() - 1, 15)) : null;
    await runTool("resumo_financeiro", { periodo, inicio: null, fim: null, referencia: ref, ambiente: "all" }, ctx);
    const label = { day: "de hoje", week: "desta semana", month: passado ? "do mês passado" : "deste mês", year: "deste ano" }[periodo];
    return { text: `Este é o resumo ${label}, calculado com os seus registros. Perguntas mais abertas, como recomendações e análises, vão funcionar quando a IA estiver ativada.` };
  }

  // ---------- registro de movimentação
  const amount = parseAmount(raw.replace(/\bdia \d{1,2}\b/g, " "));
  let kind: TxKind | null = null;
  if (/\b(fatura)\b/.test(n) && /\b(paguei|pagamento|quitei)\b/.test(n)) kind = "card_payment";
  else if (/\b(investi|apliquei|aporte|aportei)\b/.test(n)) kind = "investment";
  else if (/\b(transferi|transferencia|passei)\b/.test(n)) kind = "transfer";
  else if (/\b(recebi|ganhei|entrou|caiu|recebimento|vendi)\b/.test(n)) kind = "income";
  else if (/\b(gastei|paguei|comprei|gasto|despesa|saiu|torrei)\b/.test(n)) kind = "expense";

  if (!amount || !kind) {
    return {
      text:
        "A IA ainda não está ativada, então entendo frases simples. Exemplos:\n\n" +
        "- **Gastei R$ 32 no almoço**\n- **Recebi 1.500 de um freela**\n- **Paguei 89 de academia no cartão**\n- **Paguei a fatura de 850**\n- **Investi 500**\n- **Quanto gastei este mês?**\n- **Como estão minhas metas?**\n\n" +
        "Para registrar com todos os detalhes, use Movimentações → Nova.",
    };
  }

  const acc = (pred: (a: FinanceData["accounts"][number]) => boolean) => d.accounts.find((a) => !a.archived && pred(a));
  const isMauv = /\bmauv\b/.test(n);
  const card = acc((a) => a.type === "credit_card" && a.entity_id === personal.id);
  const checking = acc((a) => a.type === "checking" && a.entity_id === personal.id);
  const cash = acc((a) => a.type === "cash" && a.entity_id === personal.id);
  const invest = acc((a) => a.type === "investment" && a.entity_id === personal.id);
  const mauvAcc = business ? acc((a) => a.entity_id === business.id && a.type === "checking") : undefined;

  let accountId = checking?.id;
  let toAccountId: string | null = null;
  let entityId = personal.id;
  let doubt: string | null = null;

  if (kind === "expense") {
    if (/\b(cartao|credito)\b/.test(n) && card) accountId = card.id;
    else if (/\bdinheiro\b/.test(n) && cash) accountId = cash.id;
  }
  if (kind === "card_payment") { toAccountId = card?.id ?? null; }
  if (kind === "investment") { toAccountId = invest?.id ?? null; }
  if (kind === "transfer") {
    if (isMauv && mauvAcc) { accountId = mauvAcc.id; toAccountId = checking?.id ?? null; entityId = business!.id; }
    else if (/\binvest/.test(n)) { toAccountId = invest?.id ?? null; kind = "investment"; }
    else doubt = "Não identifiquei as contas da transferência: confira origem e destino em Editar.";
  }
  if (kind === "income" && isMauv) doubt = "Confira se o valor caiu na conta da MAUV ou na pessoal (use Editar para trocar a conta).";

  // categoria: preferências aprendidas > palavras-chave
  const words = kind === "income" ? INCOME_WORDS : EXPENSE_WORDS;
  const hit = words.find(([re]) => re.test(n));
  const findCat = (name: string) => {
    const kinds = kind === "income" ? ["income"] : ["expense", "liability"];
    return d.categories.find((c) => c.name === name && kinds.includes(c.kind) && !c.archived);
  };
  let categoryId: string | null = kind === "transfer" && isMauv ? findCat("Pró-labore")?.id ?? d.categories.find((c) => c.name === "Pró-labore")?.id ?? null : hit ? findCat(hit[1])?.id ?? null : null;
  if (kind === "investment") categoryId = d.categories.find((c) => c.name === "Investimentos" && c.kind === "asset" && !c.parent_id)?.id ?? null;
  const key = hit ? normalizeKey(hit[2]) : normalizeKey(n.replace(/\b(gastei|paguei|comprei|recebi|ganhei|reais|real|no|na|de|do|da|em|com|hoje|ontem|cartao|credito|r)\b/g, " ")).split(" ").slice(0, 3).join(" ");
  const rule = d.rules.find((r) => r.pattern === key);
  if (rule) categoryId = rule.category_id;

  const description =
    kind === "card_payment" ? "Pagamento da fatura"
    : kind === "investment" ? "Aporte em investimentos"
    : kind === "transfer" && isMauv ? "Pró-labore MAUV"
    : hit ? hit[2]
    : (key ? key[0].toUpperCase() + key.slice(1) : kind === "income" ? "Receita" : "Despesa");

  if (!accountId) return { text: "Não encontrei uma conta para registrar. Confira suas contas em Configurações." };
  if (["transfer", "investment", "card_payment"].includes(kind) && !toAccountId) {
    return { text: "Não encontrei a conta de destino (cartão ou investimentos). Cadastre em Configurações ou registre em Movimentações → Nova." };
  }

  const confident = !!categoryId || ["card_payment", "investment", "transfer"].includes(kind);
  const out = (await runTool("registrar_movimentacoes", {
    texto_original: message,
    itens: [{
      tipo: kind, valor: amount, data: parseDate(raw, now), descricao: description, categoria_id: categoryId,
      conta_id: accountId, conta_destino_id: toAccountId, ambiente_id: entityId,
      forma_pagamento: accountId === card?.id ? "credit" : null, parcelas: null, recorrente: false, recorrencia: null,
      chave_comerciante: key || description, confianca: confident && !doubt ? "alta" : "media", meta_id: null, bem_nome: null,
    }],
  }, ctx)) as { resultados: { salvo?: boolean; erro?: string; categoria?: string | null; pendente_de_confirmacao?: boolean }[] };

  const r = out.resultados[0];
  if (!r?.salvo) return { text: `Não consegui registrar: ${r?.erro ?? "erro desconhecido"}.` };
  const brl = amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const where = kind === "card_payment" ? " como pagamento da fatura (não conta como despesa, as compras já foram registradas)" : r.categoria ? ` em ${r.categoria}` : "";
  const parts = [`Registrei ${brl}${where}.`];
  if (!categoryId && kind === "expense") parts.push("Não reconheci a categoria: escolha em **Corrigir categoria** e eu lembro da próxima vez.");
  if (doubt) parts.push(doubt);
  if (r.pendente_de_confirmacao) parts.push("Ficou pendente até você confirmar no card.");
  return { text: parts.join(" ") };
}
