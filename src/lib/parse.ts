/** Extrai o valor em reais: "R$ 1.500,00", "85 reais", "32", "1,5 mil". */
export function parseAmount(text: string): number | null {
  const t = text.toLowerCase();
  const mil = t.match(/(\d+(?:[.,]\d+)?)\s*mil\b/);
  if (mil) return Math.round(Number(mil[1].replace(",", ".")) * 1000 * 100) / 100;
  const m = t.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?|\d+\.\d{1,2})(?!\d)/);
  if (!m) return null;
  let s = m[1];
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const v = Number(s);
  return v > 0 ? v : null;
}

