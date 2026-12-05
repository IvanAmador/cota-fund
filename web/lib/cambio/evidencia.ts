import { dataSaoPaulo, formatBrl } from "./convert";
import type { TaxaDia } from "./types";
import type { EvidenceEntry } from "@/lib/evidence";

export function linhaHistorica(e: Pick<EvidenceEntry, "timestamp" | "buyerPays" | "sellerReceives" | "treasuryAmount">, taxas: Record<string, TaxaDia>): string | null {
  if (!e.timestamp || !Number.isSafeInteger(e.timestamp) || e.buyerPays === undefined || e.sellerReceives === undefined || e.treasuryAmount === undefined) return null;
  const taxa = taxas[dataSaoPaulo(e.timestamp)];
  if (!taxa || !/^\d+$/.test(taxa.taxaE6)) return null;
  const [, month, day] = taxa.dataEfetiva.split("-");
  const rate = BigInt(taxa.taxaE6);
  return `No câmbio de ${day}/${month}: comprador ${formatBrl(e.buyerPays, rate)} · vendedor ${formatBrl(e.sellerReceives, rate)} · tesouraria ${formatBrl(e.treasuryAmount, rate)}`;
}
