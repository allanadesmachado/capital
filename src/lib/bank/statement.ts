/**
 * Leitura de extratos bancários (CSV e OFX), sem dependências e sem rede.
 * Tudo aqui é puro: recebe texto, devolve linhas normalizadas.
 *
 * Convenção: `amount` com sinal, do ponto de vista da conta do extrato
 * (positivo = entrou dinheiro, negativo = saiu). Para cartão de crédito,
 * compra = negativo (aumenta a dívida) e pagamento da fatura = positivo.
 */

export interface StatementLine {
  date: string; // YYYY-MM-DD
  amount: number; // com sinal
  description: string;
  /** Identificador do banco (FITID do OFX, "Identificador" do Nubank…). */
  bankId?: string;
}

export interface ParsedStatement {
  format: "ofx" | "csv";
  /** O próprio arquivo diz que é de cartão de crédito (OFX CREDITCARDMSGSRSV1). */
  isCreditCard?: boolean;
  lines: StatementLine[];
  /** Linhas que não deu para ler, para mostrar ao usuário. */
  skipped: number;
}

// ---------------------------------------------------------------- texto do arquivo
/** Decodifica o arquivo: UTF-8 quando válido, senão Windows-1252 (comum em OFX de bancos brasileiros). */
export function decodeFile(buf: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

export function parseStatement(text: string, fileName = ""): ParsedStatement {
  const isOfx = /\.(ofx|qfx)$/i.test(fileName) || /<OFX>|OFXHEADER/i.test(text.slice(0, 2000));
  return isOfx ? parseOFX(text) : parseCSV(text);
}

// ---------------------------------------------------------------- números e datas
/** "1.234,56", "-1234.56", "R$ -12,00", "(12,00)", "1,234.56", "12,00 D" → número com sinal. */
export function parseMoney(raw: string): number | null {
  let s = raw.trim().replace(/R\$|\s/g, "");
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const dc = s.match(/^(.*\d)([DdCc])$/); // "12,00D" / "12,00C"
  if (dc) { s = dc[1]; if (/d/i.test(dc[2])) neg = !neg; }
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  else if (s.endsWith("-")) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith("+")) s = s.slice(1);
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", "."); // 1.234,56
  else if (lastComma >= 0) s = s.replace(/,/g, ""); // 1,234.56
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // 1.234
  const v = Number(s);
  if (!Number.isFinite(v)) return null;
  return Math.round((neg ? -v : v) * 100) / 100;
}

/** "03/12/2026", "03/12/26", "2026-12-03", "03-12-2026", "20261203" → "2026-12-03". */
export function parseDateBR(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) {
    d = +r[1]; m = +r[2]; y = +r[3]; if (y < 100) y += 2000;
  } else if ((r = s.match(/^(\d{4})(\d{2})(\d{2})/))) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- OFX
function tag(block: string, name: string) {
  // Funciona com OFX SGML (sem fechamento) e XML.
  const r = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"));
  return r ? r[1].trim() : "";
}

function unescapeXml(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

export function parseOFX(text: string): ParsedStatement {
  const isCreditCard = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text);
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  const lines: StatementLine[] = [];
  let skipped = 0;
  for (const b of blocks) {
    const date = parseDateBR(tag(b, "DTPOSTED"));
    const amount = parseMoney(tag(b, "TRNAMT").replace(",", "."));
    const memo = unescapeXml(tag(b, "MEMO"));
    const name = unescapeXml(tag(b, "NAME"));
    const description = (memo && name && !memo.includes(name) ? `${name} ${memo}` : memo || name).replace(/\s+/g, " ").trim();
    if (!date || amount == null || amount === 0) { skipped++; continue; }
    lines.push({ date, amount, description: description || "Sem descrição", bankId: tag(b, "FITID") || undefined });
  }
  return { format: "ofx", isCreditCard, lines, skipped };
}

// ---------------------------------------------------------------- CSV
function detectDelimiter(sample: string) {
  const counts = [";", ",", "\t", "|"].map((d) => [d, sample.split("\n").slice(0, 20).reduce((n, l) => n + (l.split(d).length - 1), 0)] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

/** Divide CSV respeitando aspas. */
export function splitCSV(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

const DATE_COLS = /^(data|date|dt|data lancamento|data do lancamento|data de lancamento|data movimento|data mov)/;
const DESC_COLS = /^(descricao|historico|lancamento|title|titulo|memo|detalhes|description|estabelecimento|identificacao)/;
const VALUE_COLS = /^(valor|amount|value|valor \(r\$\)|valor r\$|quantia|montante)/;
const CREDIT_COLS = /^(credito|entrada|entradas|creditos)/;
const DEBIT_COLS = /^(debito|saida|saidas|debitos)/;
const ID_COLS = /^(identificador|id|fitid|documento|n documento|numero documento)$/;
const SKIP_DESC = /^(saldo|saldo anterior|saldo do dia|saldo final|s a l d o|total)\b/;

export function parseCSV(text: string): ParsedStatement {
  const delim = detectDelimiter(text);
  const rows = splitCSV(text, delim);
  // Alguns bancos colocam linhas de cabeçalho antes da tabela: procura a linha com data + valor.
  let h = rows.findIndex((r) => {
    const c = r.map(norm);
    return c.some((x) => DATE_COLS.test(x)) && c.some((x) => VALUE_COLS.test(x) || CREDIT_COLS.test(x) || DEBIT_COLS.test(x));
  });
  let col: { date: number; desc: number[]; value: number; credit: number; debit: number; id: number };
  if (h >= 0) {
    const c = rows[h].map(norm);
    const find = (re: RegExp) => c.findIndex((x) => re.test(x));
    const desc = c.map((x, i) => (DESC_COLS.test(x) ? i : -1)).filter((i) => i >= 0);
    col = { date: find(DATE_COLS), desc, value: find(VALUE_COLS), credit: find(CREDIT_COLS), debit: find(DEBIT_COLS), id: find(ID_COLS) };
  } else {
    // Sem cabeçalho: adivinha data na 1ª coluna com data, valor na última coluna numérica, descrição na maior coluna de texto.
    h = -1;
    const sample = rows.find((r) => r.some((x) => parseDateBR(x)) && r.some((x) => parseMoney(x) != null)) ?? [];
    const date = sample.findIndex((x) => parseDateBR(x));
    let value = -1;
    for (let i = sample.length - 1; i >= 0; i--) if (i !== date && parseMoney(sample[i]) != null) { value = i; break; }
    const others = sample.map((x, i) => [i, x.length] as const).filter(([i]) => i !== date && i !== value).sort((a, b) => b[1] - a[1]);
    col = { date, desc: others.length ? [others[0][0]] : [], value, credit: -1, debit: -1, id: -1 };
  }
  const lines: StatementLine[] = [];
  let skipped = 0;
  if (col.date < 0 || (col.value < 0 && col.credit < 0 && col.debit < 0)) return { format: "csv", lines, skipped: rows.length };
  for (const r of rows.slice(h + 1)) {
    const date = parseDateBR(r[col.date] ?? "");
    let amount: number | null = null;
    if (col.value >= 0) amount = parseMoney(r[col.value] ?? "");
    if (amount == null && (col.credit >= 0 || col.debit >= 0)) {
      const cr = col.credit >= 0 ? parseMoney(r[col.credit] ?? "") : null;
      const db = col.debit >= 0 ? parseMoney(r[col.debit] ?? "") : null;
      if (cr) amount = Math.abs(cr);
      else if (db) amount = -Math.abs(db);
    }
    const description = col.desc.map((i) => (r[i] ?? "").trim()).filter(Boolean).join(" - ").replace(/\s+/g, " ");
    if (SKIP_DESC.test(norm(description))) continue;
    if (!date || amount == null || amount === 0) { skipped++; continue; }
    lines.push({ date, amount, description: description || "Sem descrição", bankId: col.id >= 0 ? (r[col.id] ?? "").trim() || undefined : undefined });
  }
  return { format: "csv", lines, skipped };
}
