import { formatBrl, formatTaxa } from "@/lib/cambio/convert";

// Histórico restaurado é entrada não confiável: valide antes de converter.
export function cambioView(data: unknown) {
  if (!data || typeof data !== "object" || !("cambio" in data)) return null;
  const c = data.cambio;
  if (!c || typeof c !== "object" || !("taxaE6" in c) || !("fonteTs" in c) || !("estado" in c) || typeof c.taxaE6 !== "string" || !/^\d{1,9}$/.test(c.taxaE6) || typeof c.fonteTs !== "number" || !Number.isSafeInteger(c.fonteTs) || c.fonteTs <= 0 || c.fonteTs > 8640000000000 || (c.estado !== "atual" && c.estado !== "desatualizado")) return null;
  const taxa = BigInt(c.taxaE6);
  if (taxa < 500000n || taxa > 100000000n) return null;
  const dataFonte = new Date(c.fonteTs * 1000);
  if (!Number.isFinite(dataFonte.getTime())) return null;
  const dataTexto = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(dataFonte);
  return { label: `Câmbio USD-BRL (compra) ${formatTaxa(taxa)} · AwesomeAPI · ${dataTexto}${c.estado === "desatualizado" ? " (desatualizado)" : ""}`, valor: (v: unknown) => typeof v === "string" && /^\d+$/.test(v) ? formatBrl(BigInt(v), taxa) : null };
}
