# CAPITAL

Inteligência financeira pessoal com IA: um CFO pessoal que registra movimentações por texto, organiza, calcula e ajuda a planejar metas e patrimônio.

Arquitetura completa: veja o documento "CAPITAL — Arquitetura do MVP".

## Stack

- **Next.js 16** (App Router, TypeScript, Tailwind 4) — telas e rotas de servidor
- **Supabase** (Postgres + Auth + RLS) — projeto `capital`, região São Paulo
- **Claude** via SDK oficial `@anthropic-ai/sdk`, com tool use — o chat lê e grava dados reais
- **Recharts** — gráficos

## Modo sem IA

Sem `ANTHROPIC_API_KEY`, o app funciona por inteiro (movimentações, categorias, painel, metas, simulador, patrimônio) e o chat entende frases simples por regras, sem custo: "Gastei R$ 32 no almoço", "Recebi 1.500 de um freela", "Paguei a fatura de 850", "Investi 500", "Quanto gastei este mês?", "Como estão minhas metas?". O que não for claro fica pendente para confirmar no card. Ao adicionar a chave, o chat passa a usar o Claude automaticamente.

## Rodar localmente

```bash
npm install
cp .env.example .env.local   # já vem com a URL e a chave pública do Supabase
# edite .env.local e preencha ANTHROPIC_API_KEY (crie em https://platform.claude.com)
npm run dev
```

Abra http://localhost:3000, clique em **Primeiro acesso? Criar conta**, confirme o e-mail e entre.

> No Supabase, em Authentication → URL Configuration, deixe `http://localhost:3000` como Site URL enquanto testa localmente (e a URL da Vercel depois do deploy), para o link de confirmação voltar para o app.

### Variáveis

| Variável | Onde | Para quê |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | público | URL do projeto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | público | chave pública; a segurança vem do RLS |
| `ANTHROPIC_API_KEY` | **secreto**, só servidor | chamadas ao Claude |
| `CAPITAL_MODEL` | servidor | padrão `claude-opus-5-5`; para gastar menos, `claude-sonnet-5-5` ou `claude-haiku-5-5` |
| `CAPITAL_EFFORT` | servidor | `low` (padrão, rápido), `medium` ou `high` |

## Importar extrato do banco (CSV / OFX)

Em **Movimentações → Importar extrato**: escolha a conta, envie o arquivo exportado pelo app ou site do banco e confira a pré-visualização antes de gravar.

- **Formatos**: OFX (o melhor; quase todo banco exporta) e CSV (Nubank, Inter, Itaú, Bradesco, C6 e outros: o leitor encontra sozinho as colunas de data, descrição e valor, inclusive crédito/débito separados). O arquivo é lido no navegador; nada vai para terceiros.
- **Categorização automática**: preferências aprendidas primeiro, depois nomes de estabelecimentos (iFood, Uber, Smart Fit, Enel…) e palavras-chave. Corrigir a categoria na pré-visualização ensina o CAPITAL para as próximas importações e para o chat.
- **Sem dupla contagem**: pagamento de fatura vira *Pagamento de fatura* (conta → cartão), aplicação vira *Investimento* e resgate vira *Transferência*. No extrato do cartão, o "pagamento recebido" vem desmarcado, porque o mesmo dinheiro já aparece na conta corrente.
- **Sem duplicatas**: cada linha guarda um identificador (`external_id`: o FITID do OFX ou um hash de data + valor + texto). Reimportar o mesmo extrato não grava nada de novo. Lançamentos parecidos feitos à mão ou pelo chat (mesmo valor, até 3 dias de diferença) aparecem como *Possível duplicata*, desmarcados.
- **CSV de cartão** costuma trazer compras como valores positivos: a tela inverte os sinais sozinha (dá para desligar em *Inverter sinais*).

> Requer a migração `supabase/migrations/0002_bank_import.sql` aplicada no Supabase (SQL Editor → cole e rode). Ela só acrescenta: coluna `external_id`, origem `open_finance` e a tabela `bank_connections`.

## Open Finance (futuro, não implementado)

A importação já foi feita para receber uma conexão direta com o banco depois: um agregador entrega as transações, elas viram `StatementLine` e passam pelo mesmo caminho (categorização, duplicatas, anti-dupla contagem). O contrato está em `src/lib/bank/provider.ts` e a tabela `bank_connections` já existe.

O que você precisaria:

1. **Conta num agregador autorizado** pelo Banco Central: [Pluggy](https://pluggy.ai) (mais usado por apps brasileiros) ou [Belvo](https://belvo.com). Ambos têm ambiente de teste grátis; em produção cobram por conexão ativa/mês. Confira os preços atuais no site deles.
2. **Chaves da API** (`PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`, ou `BELVO_SECRET_ID` e `BELVO_SECRET_PASSWORD`) cadastradas como variáveis **secretas** na Vercel, nunca com prefixo `NEXT_PUBLIC_`.
3. **Implementar** `src/lib/bank/providers/<nome>.ts` (o `BankProvider`), uma rota que gera o token do widget de conexão, um webhook para sincronizar novas transações (gravando com `source = 'open_finance'`) e um botão "Conectar banco" em Configurações.
4. Cada usuário autoriza o próprio banco no widget do agregador (consentimento do Open Finance, renovado a cada 12 meses).

## Deploy (grátis)

1. Suba o código para um repositório no GitHub.
2. Em https://vercel.com, importe o repositório.
3. Cadastre as variáveis acima em Settings → Environment Variables.
4. Atualize a Site URL do Supabase para a URL da Vercel.

## Estrutura

```
supabase/migrations/      schema, RLS, gatilhos, categorias iniciais
src/lib/finance.ts        motor de cálculos (puro, testado): saldos, resumo, capacidade, metas, simulação, distribuição, compra
src/lib/ai/tools.ts       13 ferramentas que a IA pode chamar (validadas com zod, executadas com a sessão do usuário)
src/lib/ai/prompt.ts      instruções do CAPITAL + contexto mínimo (contas, categorias, preferências)
src/app/api/chat/route.ts laço de ferramentas com streaming (NDJSON)
src/app/(app)/...         páginas: chat, visão geral, metas, movimentações, patrimônio, configurações
src/lib/bank/              importação de extrato: leitura CSV/OFX, categorização, duplicatas, contrato Open Finance
src/app/(app)/movimentacoes/importar  tela de upload com pré-visualização
tests/finance.test.ts     testes das regras de cálculo e anti-dupla contagem
tests/bank.test.ts        testes da importação de extrato
```

## Testes automáticos

```bash
npm test        # regras de cálculo: fatura, investimento, pró-labore, metas, simulação, distribuição
npm run lint
npx tsc --noEmit
```

## Roteiro de teste manual

Faça na ordem; cada passo usa o anterior.

**1. Contas e saldos iniciais** — Configurações → clique em *Conta corrente*, informe o saldo real de hoje. No cartão, informe a fatura aberta como valor negativo. Confira em Patrimônio que os saldos batem.

**2. Registro por texto** — no Assistente, envie:
- `Gastei R$ 32 no almoço` → card em Alimentação › Restaurantes, gravado.
- `Gastei 85 reais no mercado hoje no cartão de crédito` → despesa na conta *Cartão de crédito*.
- `Recebi R$ 1.500 de um cliente da MAUV` → o CAPITAL deve perguntar se caiu na conta da MAUV ou na pessoal (ambiguidade relevante).
- `Paguei o aluguel de R$ 2.500` → acima do limite de confirmação (R$ 1.000): fica *Aguardando confirmação* e não entra nos cálculos até você clicar em Confirmar.

**3. Aprendizado** — no card do almoço, *Corrigir categoria* → escolha outra (ex.: Alimentação › Lanches). Depois envie `Gastei 28 no almoço`: deve cair direto na categoria corrigida. A preferência aparece em Configurações → Preferências aprendidas.

**4. Dupla contagem** — envie `Paguei a fatura do cartão de R$ 85` → tipo *Pagamento de fatura*. Na Visão geral, as despesas do mês não aumentam; o saldo da conta cai e a dívida do cartão zera. Envie `Transferi 1000 para investimentos` → total investido sobe, patrimônio não muda. Envie `A MAUV me pagou 4.000 de pró-labore` → no seletor *Pessoal* aparece como receita, em *MAUV* como saída, em *Consolidado* não muda o resultado.

**5. Edição manual** — em Movimentações, *+ Nova* cria sem IA; clique em qualquer linha para editar ou excluir; *Exportar CSV* baixa o período filtrado.

**6. Dashboard** — Visão geral: troque Dia / Semana / Mês / Trimestre / Ano e Pessoal / MAUV / Consolidado; os números devem refletir só o que foi registrado.

**7. Metas** — no Assistente: `Quero comprar um MacBook de R$ 18 mil em 12 meses, já tenho 4 mil`. Deve criar a meta e mostrar falta (R$ 14.000), por mês (R$ 1.166,67), por semana (R$ 269,23) e % da renda. Em Metas financeiras, confira o card, a distribuição pela capacidade real e as conquistas. Abra a meta: registre um aporte, mexa no simulador e nos rendimentos dos cenários.

**8. Perguntas** — `Quanto gastei com alimentação este mês?`, `Quanto posso gastar até o final do mês?`, `Como estão minhas metas?`, `Se eu guardar R$ 500 a mais por mês, quando atinjo minhas metas?`, `Posso comprar um computador de R$ 5 mil?`. As respostas devem vir com cards e números que batem com as páginas.

**9. Memória** — abra uma nova conversa e pergunte `Como está meu planejamento para o computador?`: o CAPITAL encontra a meta pelo banco.

## Regras de cálculo (resumo)

- Só **receita** e **despesa** entram no resultado.
- Compra no cartão = despesa na data da compra; **pagamento de fatura** não é despesa.
- **Investimento** e **compra de bem** mudam a composição do patrimônio, não são consumo.
- Transferência MAUV → Pessoal: receita no Pessoal, saída na MAUV, neutra no Consolidado.
- Metas são reservas sobre o dinheiro existente: aparecem como "reservado em metas" e nunca somam ao patrimônio. Metas sobrepostas não são somadas duas vezes.
- Capacidade de poupança = média de receitas − despesas dos últimos 3 meses completos (sem histórico, usa a estimativa das Configurações, sempre rotulada).
