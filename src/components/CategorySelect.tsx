"use client";
import type { Category, CategoryKind } from "@/lib/types";

/** Select agrupado por categoria pai. */
export function CategorySelect({ categories, kinds, value, onChange, className = "input" }: {
  categories: Category[]; kinds: CategoryKind[]; value: string | null; onChange: (id: string | null) => void; className?: string;
}) {
  const parents = categories.filter((c) => !c.parent_id && !c.archived && kinds.includes(c.kind)).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <select className={className} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Sem categoria</option>
      {parents.map((p) => {
        const subs = categories.filter((c) => c.parent_id === p.id && !c.archived).sort((a, b) => a.name.localeCompare(b.name));
        return (
          <optgroup key={p.id} label={p.name}>
            <option value={p.id}>{p.name}</option>
            {subs.map((s) => <option key={s.id} value={s.id}>{p.name} › {s.name}</option>)}
          </optgroup>
        );
      })}
    </select>
  );
}

export const kindsForTx = (kind: string): CategoryKind[] =>
  kind === "income" ? ["income"] : kind === "expense" ? ["expense", "liability"] : kind === "investment" || kind === "asset_purchase" ? ["asset"] : ["income", "expense"];
