import type { Affordability, AllocationPlan, PeriodSummary, Position } from "./finance";
import type { TxKind, TxStatus } from "./types";

export interface GoalCardData {
  id: string;
  name: string;
  category: string;
  target: number;
  accumulated: number;
  remaining: number;
  progress: number;
  targetDate: string | null;
  requiredMonthly: number | null;
  health: string;
  priority: number;
  etaAtPace: string | null;
}

/** Componentes visuais que a IA pode anexar às respostas (gerados pelo servidor a partir de dados reais). */
export type Card =
  | {
      type: "transaction";
      id: string;
      kind: TxKind;
      status: TxStatus;
      amount: number;
      date: string;
      description: string;
      categoryId: string | null;
      categoryLabel: string | null;
      account: string;
      toAccount: string | null;
      entity: string;
    }
  | { type: "summary"; scope: string; period: PeriodSummary; previous: PeriodSummary; position: Position; reserved: number; free: number }
  | {
      type: "goals";
      metrics: GoalCardData[];
      overview: { totalTarget: number; totalAccumulated: number; totalRemaining: number; overlapsNote: string | null } | null;
    }
  | {
      type: "simulation";
      input: { target: number; initial: number; monthly: number };
      months: number | null;
      scenarios: { label: string; assumptions: string; months: number | null; series: { month: number; balance: number }[] }[];
      required: { sem_rendimento: number; realista: number } | null;
    }
  | { type: "allocation"; plan: AllocationPlan; basis: string }
  | { type: "affordability"; description: string; result: Affordability };

export interface StoredMessageContent {
  text: string;
  cards?: Card[];
  /** Blocos crus da API (assistente + resultados de ferramentas) para continuar a conversa. */
  api?: unknown[];
}
