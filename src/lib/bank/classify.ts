/**
 * Transforma linhas de extrato em movimentações do CAPITAL.
 * Puro e testável: categoriza por regras, detecta reimportação e possíveis duplicatas,
 * e respeita as regras anti-dupla contagem (fatura de cartão não é despesa, aporte não é consumo).
 */
import { normalizeKey } from "../finance";
import { EXPENSE_WORDS, INCOME_WORDS } from "../keywords";
import type { Account, Category, CategoryKind, FinanceData, TxKind } from "../types";
import type { StatementLine } from "./statement";

export type ImportStatus = "new" | "imported" | "duplicate" | "needs_account" | "review";

export interface ImportRow {
  /** Identificador estável da linha (vai para transactions.external_id). */
  externalId: string;
  line: StatementLine;
  kind: TxKind;
  categoryId: string | null;
  /** Conta do outro lado, para transferência, aporte e pagamento de fatura. */
  counterAccountId: string | null;
  include: boolean;
  status: ImportStatus;
  note?: string;
  merchantKey: string;
  paymentMethod: string | null;
}

export const NEEDS_COUNTER: TxKind[] = ["transfer", "investment", "card_payment"];

// Palavras que os bancos colocam em volta do nome do estabelecimento.
const NOISE = /\b(compra|compras|no|na|com|cartao|debito|credito|deb|cred|elo|visa|master|mastercard|maestro|electron|mc|aut|pix|qr|code|enviado|enviada|recebido|recebida|transferencia|transf|ted|doc|tef|pagamento|pagto|pgto|pag|boleto|de|do|da|dos|das|para|pelo|pela|via|em|conta|a|o|e|ltda|me|sa|eireli|br|bco|banco|agencia|ag|cc|s)\b/g;

/** Chave do comerciante: texto limpo, sem números e sem palavras do banco, até 4 palavras. */
export function merchantKeyOf(description: string) {
  const key = normalizeKey(description).replace(NOISE, " ").replace(/\b[a-z]\b/g, " ").replace(/\s+/g, " ").trim();
  return key.split(" ").slice(0, 4).join(" ") || normalizeKey(description).split(" ").slice(0, 4).join(" ");
}

/** Hash curto e estável (FNV-1a 32 bits), igual no navegador e no servidor. */
export function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

// Palavras extras que aparecem em extratos (sem acento, minúsculas).
const BANK_EXPENSE_WORDS: [RegExp, string][] = [
  [/\b(tarifa|tar|anuidade|iof|cesta|manutencao conta|taxa)\b/, "Taxas bancárias"],
  [/\b(drogasil|droga raia|raia|drogaria|pague menos|panvel|pacheco)\b/, "Farmácia"],
  [/\b(shell|ipiranga|petrobras|br mania|auto posto)\b/, "Combustível"],
  [/\b(carrefour|assai|atacadao|pao de acucar|zaffari|sams club|supermercado|hipermercado)\b/, "Supermercado"],
  [/\b(ifd|ifood|rappi|ze delivery|aiqfome)\b/, "Delivery"],
  [/\b(uber|uber trip|99app|99 pop|99pop|cabify)\b/, "App de transporte"],
  [/\b(netflix|spotify|disney|hbo max|prime video|globoplay|deezer|youtube premium|apple com bill)\b/, "Streaming"],
  [/\b(google|microsoft|adobe|notion|figma|canva|github|openai|anthropic|chatgpt)\b/, "Software"],
  [/\b(amazon|mercado livre|mercadolivre|shopee|aliexpress|magalu|magazine luiza|americanas)\b/, "Diversos"],
  [/\b(smart fit|smartfit|bluefit|bodytech|gympass|wellhub|totalpass)\b/, "Academia"],
  [/\b(enel|cemig|copel|celesc|coelba|energisa|cpfl|neoenergia)\b/, "Energia"],
  [/\b(sabesp|copasa|sanepar|cedae|embasa|caesb)\b/, "Água"],
  [/\b(vivo|claro|tim celular|oi fibra|net servicos|nio fibra)\b/, "Internet"],
  [/\b(latam|gol linhas|azul linhas|decolar|booking|airbnb)\b/, "Passagens"],
  [/\b(starbucks|cafeteria|coffee)\b/, "Café"],
  [/\b(mcdonalds|mc donalds|burger king|subway|outback|habibs|giraffas|spoleto)\b/, "Restaurantes"],
  [/\b(das|simples nacional|darf|receita federal)\b/, "DAS / Simples"],
  [/\b(iptu|ipva|detran)\b/, "IPTU / IPVA"],
];

// Fatura de cartão, aportes e resgates (não são receita nem despesa).
const CARD_PAYMENT = /\b(pagamento|pagto|pgto|pag)\s*(de\s*|da\s*)?(fatura|cartao)\b|\bfatura\s*(do\s*)?cartao\b|\bpagamento recebido\b|\bfatura\b/;
const INVESTMENT = /\b(aplicacao|aplic|aplicacoes|investimento|invest|cdb|lci|lca|tesouro|poupanca|caixinha|guardado|guardar|cofrinho|porquinho)\b/;
const REDEMPTION = /\b(resgate|resg|resgatado|retirada caixinha)\b/;
const INCOME_YIELD = /\b(rendimento|rendimentos|juros|dividendo|dividendos|rend pago|remuneracao)\b/;
const REFUND = /\b(estorno|reembolso|devolucao|cashback|chargeback)\b/;

function guessPaymentMethod(n: string, account: Account): string | null {
  if (account.type === "credit_card") return "credit";
  if (/\bpix\b/.test(n)) return "pix";
  if (/\bboleto\b/.test(n)) return "boleto";
  if (/\b(ted|doc|transf|transferencia)\b/.test(n)) return "transfer";
  if (/\b(debito|deb|compra)\b/.test(n)) return "debit";
  return null;
}

const KINDS_FOR: Record<TxKind, CategoryKind[]> = {
  income: ["income"],
  expense: ["expense", "liability"],
  investment: ["asset"],
  asset_purchase: ["asset"],
  transfer: [],
  card_payment: [],
};

export interface BuildOptions {
  /** Inverte os sinais do arquivo (alguns CSVs de cartão trazem compras como positivas). */
  invert?: boolean;
}

/** Conta "do outro lado" preferida: mesmo ambiente primeiro. */
function pickAccount(accounts: Account[], type: Account["type"], entityId: string, excludeId: string) {
  const list = accounts.filter((a) => !a.archived && a.type === type && a.id !== excludeId);
  return list.find((a) => a.entity_id === entityId) ?? list[0] ?? null;
}

export function buildImport(lines: StatementLine[], account: Account, data: Pick<FinanceData, "accounts" | "categories" | "rules" | "transactions">, opts: BuildOptions = {}): ImportRow[] {
  const cats = data.categories.filter((c) => !c.archived);
  const byName = (name: string, kinds: CategoryKind[]) => cats.find((c) => c.name === name && kinds.includes(c.kind) && c.parent_id) ?? cats.find((c) => c.name === name && kinds.includes(c.kind));
  const catById = new Map<string, Category>(cats.map((c) => [c.id, c]));
  const isCard = account.type === "credit_card";

  // Já importadas desta conta: pelo identificador gravado.
  const importedIds = new Set(data.transactions.filter((t) => t.external_id && (t.account_id === account.id || t.to_account_id === account.id)).map((t) => t.external_id!));
  // Candidatas a duplicata: lançadas à mão/pelo chat nesta conta, ainda sem identificador de banco.
  const manual = data.transactions.filter((t) => !t.deleted_at && !t.external_id && (t.account_id === account.id || t.to_account_id === account.id));
  const usedManual = new Set<string>();
  const seen = new Map<string, number>();

  return lines.map((raw) => {
    const line = opts.invert ? { ...raw, amount: -raw.amount } : raw;
    const n = normalizeKey(line.description);
    const merchantKey = merchantKeyOf(line.description);
    const out = line.amount > 0;
    const value = Math.abs(line.amount);

    // Identificador: o do banco quando existe, senão um hash de data+valor+texto (com contador para compras iguais no mesmo dia).
    const base = line.bankId ? `b:${line.bankId}` : `h:${hash(`${line.date}|${line.amount.toFixed(2)}|${n}`)}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    const externalId = line.bankId || nth === 1 ? base : `${base}#${nth}`;

    let kind: TxKind = out ? "income" : "expense";
    let counterAccountId: string | null = null;
    let categoryId: string | null = null;
    let include = true;
    let status: ImportStatus = "new";
    let note: string | undefined;

    if (isCard) {
      if (out && CARD_PAYMENT.test(n)) {
        // Pagamento da fatura visto pelo cartão: o mesmo dinheiro aparece no extrato da conta corrente.
        kind = "card_payment";
        counterAccountId = pickAccount(data.accounts, "checking", account.entity_id, account.id)?.id ?? null;
        include = false;
        status = "review";
        note = "Pagamento da fatura. Desmarcado para não contar duas vezes se você também importar a conta corrente.";
      } else if (out) {
        kind = "income";
        categoryId = byName("Outras receitas", ["income"])?.id ?? null;
        if (REFUND.test(n)) note = "Estorno no cartão: entra como receita.";
      }
    } else if (!out && CARD_PAYMENT.test(n)) {
      kind = "card_payment";
      counterAccountId = pickAccount(data.accounts, "credit_card", account.entity_id, account.id)?.id ?? null;
      note = "Pagamento de fatura: não conta como despesa (as compras já estão no cartão).";
    } else if (!out && INVESTMENT.test(n)) {
      kind = "investment";
      counterAccountId = pickAccount(data.accounts, "investment", account.entity_id, account.id)?.id ?? null;
      categoryId = cats.find((c) => c.name === "Investimentos" && c.kind === "asset" && !c.parent_id)?.id ?? null;
    } else if (out && REDEMPTION.test(n)) {
      kind = "transfer";
      counterAccountId = pickAccount(data.accounts, "investment", account.entity_id, account.id)?.id ?? null;
      note = "Resgate de investimento: transferência, não é receita.";
    } else if (out && INCOME_YIELD.test(n)) {
      categoryId = byName("Rendimentos", ["income"])?.id ?? null;
    }

    if (kind === "expense") {
      // Nomes de estabelecimentos primeiro (mais específicos), depois palavras genéricas.
      for (const [re, name] of [...BANK_EXPENSE_WORDS, ...EXPENSE_WORDS]) {
        if (!re.test(n)) continue;
        categoryId = byName(name, ["expense", "liability"])?.id ?? null;
        if (categoryId) break;
      }
    } else if (kind === "income" && !categoryId) {
      for (const [re, name] of INCOME_WORDS) {
        if (!re.test(n)) continue;
        categoryId = byName(name, ["income"])?.id ?? null;
        if (categoryId) break;
      }
    }

    // Preferência aprendida vence o palpite por palavra-chave.
    const rule = data.rules.find((r) => r.pattern === merchantKey) ??
      data.rules.find((r) => r.pattern.length >= 4 && ` ${n} `.includes(` ${r.pattern} `));
    const ruleCat = rule ? catById.get(rule.category_id) : undefined;
    if (ruleCat && KINDS_FOR[kind].includes(ruleCat.kind)) categoryId = ruleCat.id;

    if (NEEDS_COUNTER.includes(kind) && !counterAccountId) {
      include = false;
      status = "needs_account";
      note = kind === "card_payment" ? "Pagamento de fatura, mas não há conta de cartão cadastrada. Escolha a conta ou cadastre em Configurações."
        : "Escolha a conta de investimentos (ou cadastre em Configurações).";
    }

    if (importedIds.has(externalId)) {
      include = false;
      status = "imported";
      note = "Já importada antes.";
    } else if (status !== "review") {
      // Mesmo valor, mesmo sentido, até 3 dias de diferença: provavelmente lançada à mão ou pelo chat.
      const day = Date.parse(line.date);
      const dup = manual.find((t) => {
        if (usedManual.has(t.id) || Math.abs(Number(t.amount) - value) > 0.005) return false;
        if (Math.abs(Date.parse(t.occurred_on) - day) > 3 * 86400000) return false;
        const incoming = t.to_account_id === account.id || (t.account_id === account.id && t.kind === "income");
        return incoming === out;
      });
      if (dup) {
        usedManual.add(dup.id);
        include = false;
        status = "duplicate";
        note = `Parece já registrada: "${dup.description}" em ${dup.occurred_on.split("-").reverse().join("/")}.`;
      }
    }

    return { externalId, line, kind, categoryId, counterAccountId, include, status, note, merchantKey, paymentMethod: guessPaymentMethod(n, account) };
  });
}

/** Linha pronta para inserir em `transactions`. Lança erro se faltar algo obrigatório. */
export function toInsert(row: ImportRow, account: Account, accounts: Account[]) {
  const value = Math.abs(row.line.amount);
  const needs = NEEDS_COUNTER.includes(row.kind);
  if (needs && (!row.counterAccountId || row.counterAccountId === account.id)) throw new Error(`Escolha a outra conta para "${row.line.description}".`);
  // Dinheiro saindo da conta do extrato: origem = ela. Entrando: origem = a outra conta.
  const entering = row.line.amount > 0;
  const accountId = needs && entering ? row.counterAccountId! : account.id;
  const toAccountId = needs ? (entering ? account.id : row.counterAccountId) : null;
  const entityId = accounts.find((a) => a.id === accountId)?.entity_id ?? account.entity_id;
  const description = row.line.description.replace(/\s+/g, " ").trim().slice(0, 200) || "Sem descrição";
  return {
    entity_id: entityId,
    kind: row.kind,
    status: "confirmed" as const,
    amount: Math.round(value * 100) / 100,
    occurred_on: row.line.date,
    description,
    category_id: row.kind === "card_payment" || row.kind === "transfer" ? null : row.categoryId,
    account_id: accountId,
    to_account_id: toAccountId,
    payment_method: row.paymentMethod,
    merchant_key: row.merchantKey || null,
    source: "import" as const,
    external_id: row.externalId,
    raw_text: row.line.description.slice(0, 500),
  };
}
