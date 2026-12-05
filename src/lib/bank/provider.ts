/**
 * Ponto de encaixe para Open Finance (Pluggy, Belvo…). Ainda NÃO implementado.
 *
 * A ideia: um agregador devolve as transações da conta conectada, a gente converte para
 * `StatementLine` e reaproveita exatamente o mesmo caminho da importação de extrato
 * (`buildImport` → pré-visualização → `toInsert`). Assim categorização, duplicatas e as
 * regras anti-dupla contagem valem igual para arquivo e para conexão direta.
 *
 * Para implementar um provedor:
 * 1. Criar `src/lib/bank/providers/<nome>.ts` com `import "server-only"` exportando um `BankProvider`.
 * 2. Rotas de servidor em `src/app/api/bank/...` para: gerar o token do widget de conexão,
 *    receber o webhook do agregador e sincronizar (gravando com source = 'open_finance').
 * 3. Guardar a conexão em `bank_connections` e ligar cada conta em `accounts.external_provider/external_id`.
 * As chaves do agregador ficam só no servidor (ver README, seção Open Finance).
 */
import type { StatementLine } from "./statement";

export interface ProviderAccount {
  externalId: string;
  name: string;
  type: "checking" | "savings" | "credit_card" | "investment";
  balance?: number;
}

export interface BankProvider {
  id: "pluggy" | "belvo";
  /** Token curto para abrir o widget de conexão do agregador no navegador. */
  createConnectToken(userId: string): Promise<string>;
  listAccounts(itemId: string): Promise<ProviderAccount[]>;
  /** Transações no formato comum. `bankId` deve ser o id da transação no agregador. */
  fetchTransactions(accountExternalId: string, from: string, to: string): Promise<StatementLine[]>;
}
