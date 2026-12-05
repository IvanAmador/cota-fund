import type { TaxaDia } from "./types";

export async function buscarTaxas(datas: string[], signal: AbortSignal): Promise<Record<string, TaxaDia>> {
  const taxas: Record<string, TaxaDia> = {};
  for (let i = 0; i < datas.length; i += 31) {
    const response = await fetch(`/api/cambio/historico?datas=${datas.slice(i, i + 31).join(",")}`, { signal, cache: "no-store" });
    if (!response.ok) throw new Error("Câmbio histórico indisponível.");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || !("taxas" in body) || !body.taxas || typeof body.taxas !== "object") throw new Error("Resposta de câmbio inválida.");
    const raw = body.taxas as Record<string, unknown>;
    for (const data of datas.slice(i, i + 31)) {
      const value = raw[data];
      if (value && typeof value === "object" && "taxaE6" in value && typeof value.taxaE6 === "string" && /^\d+$/.test(value.taxaE6) && BigInt(value.taxaE6) >= 500_000n && BigInt(value.taxaE6) <= 100_000_000n && "dataEfetiva" in value && typeof value.dataEfetiva === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.dataEfetiva)) taxas[data] = { taxaE6: value.taxaE6, dataEfetiva: value.dataEfetiva };
      else taxas[data] = null;
    }
  }
  return taxas;
}
