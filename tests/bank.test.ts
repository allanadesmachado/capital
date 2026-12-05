import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV, parseOFX, parseMoney, parseDateBR, parseStatement } from "../src/lib/bank/statement";
import { buildImport, toInsert, merchantKeyOf } from "../src/lib/bank/classify";
import type { Account, Category, CategoryRule, Transaction } from "../src/lib/types";

test("valores e datas de extrato", () => {
  assert.equal(parseMoney("1.234,56"), 1234.56);
  assert.equal(parseMoney("-1234.56"), -1234.56);
  assert.equal(parseMoney("R$ -12,00"), -12);
  assert.equal(parseMoney("(12,00)"), -12);
  assert.equal(parseMoney("1,234.56"), 1234.56);
  assert.equal(parseMoney("12,00 D"), -12);
  assert.equal(parseMoney("12,00C"), 12);
  assert.equal(parseMoney("1.500"), 1500);
  assert.equal(parseMoney("-8.5"), -8.5);
  assert.equal(parseMoney("abc"), null);
  assert.equal(parseDateBR("03/12/2026"), "2026-12-03");
  assert.equal(parseDateBR("03/12/26"), "2026-12-03");
  assert.equal(parseDateBR("2026-12-03"), "2026-12-03");
  assert.equal(parseDateBR("20261203120000[-3:BRT]"), "2026-12-03");
  assert.equal(parseDateBR("31/13/2026"), null);
});

test("CSV da conta Nubank", () => {
  const csv = "Data,Valor,Identificador,Descrição\n01/12/2026,-32.50,abc-1,Compra no débito - Restaurante Sabor\n02/12/2026,1500.00,abc-2,Transferência recebida pelo Pix - CLIENTE X\n";
  const r = parseCSV(csv);
  assert.equal(r.lines.length, 2);
  assert.deepEqual(r.lines[0], { date: "2026-12-01", amount: -32.5, description: "Compra no débito - Restaurante Sabor", bankId: "abc-1" });
  assert.equal(r.lines[1].amount, 1500);
});

test("CSV com linhas antes do cabeçalho, ponto e vírgula e saldo", () => {
  const csv = "Extrato Conta Corrente\nConta;12345\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n03/12/2026;Pix enviado;Fulano;-1.200,00;3.000,00\n03/12/2026;Saldo do dia;;;3.000,00\n04/12/2026;Compra cartão;IFOOD *LANCHE;-45,90;2.954,10\n";
  const r = parseCSV(csv);
  assert.equal(r.lines.length, 2);
  assert.equal(r.lines[0].amount, -1200);
  assert.equal(r.lines[0].description, "Pix enviado - Fulano");
  assert.equal(r.lines[1].description, "Compra cartão - IFOOD *LANCHE");
});

test("CSV com colunas de crédito e débito separadas", () => {
  const csv = "data;descricao;credito;debito\n05/12/2026;SALARIO EMPRESA;5000,00;\n06/12/2026;ENEL ENERGIA;;180,30\n";
  const r = parseCSV(csv);
  assert.deepEqual(r.lines.map((l) => l.amount), [5000, -180.3]);
});

const OFX = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261201100000[-3:BRT]
<TRNAMT>-89.90
<FITID>F1
<MEMO>SMART FIT MENSALIDADE
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261205
<TRNAMT>-850.00
<FITID>F2
<MEMO>PAGAMENTO DE FATURA CARTAO
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261206
<TRNAMT>-500,00
<FITID>F3
<MEMO>APLICACAO CDB
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test("OFX SGML", () => {
  const r = parseStatement(OFX, "extrato.ofx");
  assert.equal(r.format, "ofx");
  assert.equal(r.isCreditCard, false);
  assert.equal(r.lines.length, 3);
  assert.deepEqual(r.lines[0], { date: "2026-12-01", amount: -89.9, description: "SMART FIT MENSALIDADE", bankId: "F1" });
  assert.equal(r.lines[2].amount, -500);
  assert.equal(parseOFX("<OFX><CREDITCARDMSGSRSV1></CREDITCARDMSGSRSV1></OFX>").isCreditCard, true);
});

// ---------------------------------------------------------------- classificação
const acc = (id: string, type: Account["type"], entity = "P"): Account => ({ id, entity_id: entity, name: id, type, opening_balance: 0, opening_date: "2026-01-01", credit_limit: null, closing_day: null, due_day: null, archived: false });
const cat = (id: string, name: string, kind: Category["kind"], parent: string | null = "root"): Category => ({ id, parent_id: parent, kind, name, is_essential: false, archived: false });
const accounts = [acc("cc", "checking"), acc("card", "credit_card"), acc("inv", "investment"), acc("mauv", "checking", "M")];
const categories = [cat("academia", "Academia", "expense"), cat("delivery", "Delivery", "expense"), cat("lanches", "Lanches", "expense"),
  cat("salario", "Salário", "income", null), cat("invest", "Investimentos", "asset", null), cat("outras", "Outras receitas", "income", null), cat("energia", "Energia", "expense")];
const base = { accounts, categories, rules: [] as CategoryRule[], transactions: [] as Transaction[] };

test("categoriza e respeita anti-dupla contagem", () => {
  const rows = buildImport(parseOFX(OFX).lines, accounts[0], base);
  assert.equal(rows[0].kind, "expense");
  assert.equal(rows[0].categoryId, "academia");
  assert.equal(rows[1].kind, "card_payment");
  assert.equal(rows[1].counterAccountId, "card");
  assert.equal(rows[1].include, true);
  assert.equal(rows[2].kind, "investment");
  assert.equal(rows[2].counterAccountId, "inv");
  const ins = toInsert(rows[1], accounts[0], accounts);
  assert.equal(ins.account_id, "cc");
  assert.equal(ins.to_account_id, "card");
  assert.equal(ins.category_id, null);
  assert.equal(ins.source, "import");
  assert.equal(ins.external_id, "b:F2");
});

test("no extrato do cartão, compra vira despesa e pagamento da fatura vem desmarcado", () => {
  const csv = "date,title,amount\n2026-12-01,iFood *Lanche,45.90\n2026-12-05,Pagamento recebido,-850.00\n";
  // CSV de cartão traz compra positiva: o usuário (ou a tela, automaticamente) inverte os sinais.
  const rows = buildImport(parseCSV(csv).lines, accounts[1], base, { invert: true });
  assert.equal(rows[0].kind, "expense");
  assert.equal(rows[0].categoryId, "delivery");
  assert.equal(rows[1].kind, "card_payment");
  assert.equal(rows[1].include, false);
  const ins = toInsert({ ...rows[1], include: true }, accounts[1], accounts);
  assert.equal(ins.account_id, "cc"); // dinheiro sai da conta corrente
  assert.equal(ins.to_account_id, "card");
});

test("resgate é transferência; preferência aprendida vence a palavra-chave", () => {
  const lines = [
    { date: "2026-12-07", amount: 300, description: "RESGATE CDB" },
    { date: "2026-12-08", amount: -25, description: "Compra no débito - IFOOD *PADARIA BOA" },
  ];
  const rules: CategoryRule[] = [{ id: "r", pattern: merchantKeyOf("Compra no débito - IFOOD *PADARIA BOA"), category_id: "lanches", entity_id: null, hits: 1 }];
  const rows = buildImport(lines, accounts[0], { ...base, rules });
  assert.equal(rows[0].kind, "transfer");
  const ins = toInsert(rows[0], accounts[0], accounts);
  assert.equal(ins.account_id, "inv");
  assert.equal(ins.to_account_id, "cc");
  assert.equal(rows[1].categoryId, "lanches");
});

test("reimportação e possíveis duplicatas ficam desmarcadas", () => {
  const tx = (o: Partial<Transaction>): Transaction => ({ id: Math.random().toString(), entity_id: "P", kind: "expense", status: "confirmed", amount: 0, occurred_on: "2026-12-01", description: "x", category_id: null, account_id: "cc", to_account_id: null, asset_id: null, goal_id: null, payment_method: null, installments: null, is_recurring: false, recurrence: null, merchant_key: null, source: "manual", created_at: "", deleted_at: null, external_id: null, ...o });
  const transactions = [
    tx({ amount: 89.9, external_id: "b:F1", source: "import" }), // já importada
    tx({ amount: 850, kind: "card_payment", to_account_id: "card", occurred_on: "2026-12-04", description: "Paguei a fatura" }), // lançada no chat
  ];
  const rows = buildImport(parseOFX(OFX).lines, accounts[0], { ...base, transactions });
  assert.equal(rows[0].status, "imported");
  assert.equal(rows[0].include, false);
  assert.equal(rows[1].status, "duplicate");
  assert.equal(rows[1].include, false);
  assert.equal(rows[2].status, "new");
});

test("duas compras iguais no mesmo dia geram identificadores diferentes", () => {
  const line = { date: "2026-12-01", amount: -5, description: "CAFE" };
  const rows = buildImport([line, line], accounts[0], base);
  assert.notEqual(rows[0].externalId, rows[1].externalId);
});

test("sem conta de cartão, pagamento de fatura não é importado como despesa", () => {
  const rows = buildImport([{ date: "2026-12-05", amount: -850, description: "PAGAMENTO FATURA" }], accounts[0], { ...base, accounts: [accounts[0]] });
  assert.equal(rows[0].kind, "card_payment");
  assert.equal(rows[0].status, "needs_account");
  assert.equal(rows[0].include, false);
});
