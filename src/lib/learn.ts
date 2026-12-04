import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeKey } from "./finance";

/** Guarda a preferência: textos com a mesma chave passam a usar esta categoria. */
export async function learnRule(sb: SupabaseClient, text: string, categoryId: string, entityId: string | null) {
  const pattern = normalizeKey(text);
  if (pattern.length < 2) return false;
  const { data: existing } = await sb.from("category_rules").select("id,hits").eq("pattern", pattern).maybeSingle();
  if (existing) {
    await sb.from("category_rules").update({ category_id: categoryId, hits: existing.hits + 1, updated_at: new Date().toISOString() }).eq("id", existing.id);
  } else {
    await sb.from("category_rules").insert({ pattern, category_id: categoryId, entity_id: entityId });
  }
  return true;
}
