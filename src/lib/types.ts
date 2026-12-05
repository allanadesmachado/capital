export type EntityKind = "personal" | "business";
export type AccountType = "checking" | "savings" | "cash" | "wallet" | "credit_card" | "investment";
export type CategoryKind = "expense" | "income" | "asset" | "liability";
export type TxKind = "income" | "expense" | "transfer" | "investment" | "card_payment" | "asset_purchase";
export type TxStatus = "confirmed" | "pending";
export type GoalStatus = "active" | "paused" | "done";

export interface Profile {
  id: string;
  display_name: string | null;
  emergency_months: number;
  monthly_income_estimate: number | null;
  monthly_expense_estimate: number | null;
  confirm_threshold: number;
}

export interface Entity {
  id: string;
  kind: EntityKind;
  name: string;
}

export interface Account {
  id: string;
  entity_id: string;
  name: string;
  type: AccountType;
  opening_balance: number;
  opening_date: string;
  credit_limit: number | null;
  closing_day: number | null;
  due_day: number | null;
  archived: boolean;
}

export interface Category {
  id: string;
  parent_id: string | null;
  kind: CategoryKind;
  name: string;
  is_essential: boolean;
  archived: boolean;
}

export interface Transaction {
  id: string;
  entity_id: string;
  kind: TxKind;
  status: TxStatus;
  amount: number;
  occurred_on: string; // YYYY-MM-DD
  description: string;
  category_id: string | null;
  account_id: string;
  to_account_id: string | null;
  asset_id: string | null;
  goal_id: string | null;
  payment_method: string | null;
  installments: number | null;
  is_recurring: boolean;
  recurrence: string | null;
  merchant_key: string | null;
  external_id?: string | null;
  source: string;
  created_at: string;
  deleted_at: string | null;
}

export interface Goal {
  id: string;
  entity_id: string;
  name: string;
  description: string | null;
  category: string;
  target_amount: number;
  initial_amount: number;
  start_date: string;
  target_date: string | null;
  priority: number;
  importance: number;
  monthly_plan: number | null;
  linked_account_id: string | null;
  overlaps_goal_id: string | null;
  image_url: string | null;
  status: GoalStatus;
  completed_at: string | null;
  created_at: string;
}

export interface GoalContribution {
  id: string;
  goal_id: string;
  amount: number;
  occurred_on: string;
  transaction_id: string | null;
  note: string | null;
}

export interface Asset {
  id: string;
  entity_id: string;
  name: string;
  type: string;
  value: number;
  acquired_on: string | null;
  is_liquid: boolean;
  archived: boolean;
}

export interface Liability {
  id: string;
  entity_id: string;
  name: string;
  type: string;
  balance: number;
  monthly_payment: number | null;
  interest_rate_monthly: number | null;
  archived: boolean;
}

export interface CategoryRule {
  id: string;
  pattern: string;
  category_id: string;
  entity_id: string | null;
  hits: number;
}

/** Todos os dados de um usuário necessários para os cálculos. */
export interface FinanceData {
  profile: Profile | null;
  entities: Entity[];
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  goals: Goal[];
  contributions: GoalContribution[];
  assets: Asset[];
  liabilities: Liability[];
  rules: CategoryRule[];
}

/** "all" = consolidado; senão o id do ambiente (Pessoal / MAUV). */
export type Scope = "all" | string;

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  checking: "Conta corrente",
  savings: "Poupança",
  cash: "Dinheiro",
  wallet: "Carteira digital",
  credit_card: "Cartão de crédito",
  investment: "Investimento",
};

export const TX_KIND_LABEL: Record<TxKind, string> = {
  income: "Receita",
  expense: "Despesa",
  transfer: "Transferência",
  investment: "Investimento",
  card_payment: "Pagamento de fatura",
  asset_purchase: "Compra de bem",
};

export const GOAL_CATEGORIES = [
  "Reserva de emergência",
  "Compras e bens",
  "Viagens",
  "Educação",
  "Imóveis",
  "Veículos",
  "Investimentos",
  "Construção de patrimônio",
  "Objetivos pessoais",
  "Outros",
] as const;

export const LIQUID_TYPES: AccountType[] = ["checking", "savings", "cash", "wallet"];
