import { formatBrl } from "./convert";
import type { Moeda } from "./preferencia";
export function apresentar(usd6: bigint, o: { tipo: "consulta" | "transacao"; moeda: Moeda; taxaE6: bigint | null; tusd: string }): { principal: string; secundario: string | null } {
  if (o.taxaE6 === null || (o.tipo === "consulta" && o.moeda === "tUSD")) return { principal: o.tusd, secundario: null };
  const brl = formatBrl(usd6, o.taxaE6);
  return o.tipo === "consulta" ? { principal: brl, secundario: o.tusd } : { principal: o.tusd, secundario: brl };
}
