import { formatBrl } from "@/lib/cambio/convert";
import type { Cotacao } from "@/lib/cambio/types";

export type RetratoCambio = { taxaE6: string; fonteTs: number; estado: "atual" | "desatualizado" };
type Nome = "getWalletSummary" | "getFundOverview" | "listOffers" | "analyzeOffer";
type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
export function comReais<T>(ferramenta: Nome, resultado: T, cotacao: Cotacao): T & { cambio?: RetratoCambio } {
  if (cotacao.estado === "indisponivel" || !objeto(resultado) || resultado.status === "unverified") return resultado as T & { cambio?: RetratoCambio };
  const taxa = BigInt(cotacao.taxaE6);
  const campos = (v: unknown, pares: [string, string][]): unknown => {
    if (!objeto(v)) return v;
    const copia = { ...v };
    for (const [origem, destino] of pares) if (typeof v[origem] === "string" && /^\d+$/.test(v[origem] as string)) copia[destino] = formatBrl(BigInt(v[origem] as string), taxa);
    return copia;
  };
  const raiz: Obj = { ...resultado };
  if (ferramenta === "getWalletSummary") {
    Object.assign(raiz, campos(raiz, [["usdBalance", "usdBalanceBrl"], ["patrimonioTotalUsd6", "patrimonioTotalBrl"]]));
    if (Array.isArray(raiz.funds)) raiz.funds = raiz.funds.map(v => campos(v, [["navUsd6", "navBrl"], ["valorEstimadoUsd6", "valorEstimadoBrl"]]));
  } else if (ferramenta === "getFundOverview") {
    Object.assign(raiz, campos(raiz, [["plUsd6", "plBrl"], ["cashUsd6", "cashBrl"]]));
    raiz.nav = campos(raiz.nav, [["usd6", "brl"]]);
  } else if (ferramenta === "listOffers") {
    raiz.reference = campos(raiz.reference, [["navUsd6", "navBrl"], ["bandMinUsd6", "bandMinBrl"], ["bandMaxUsd6", "bandMaxBrl"]]);
    if (Array.isArray(raiz.offers)) raiz.offers = raiz.offers.map(v => campos(v, [["priceUsd6", "priceBrl"]]));
  } else {
    raiz.offer = campos(raiz.offer, [["priceUsd6", "priceBrl"]]);
    raiz.quote = campos(raiz.quote, ["gross", "spread", "penalty", "buyerPays", "sellerReceives", "treasury"].map((v): [string, string] => [v + "Usd6", v + "Brl"]));
  }
  return { ...raiz, cambio: { taxaE6: cotacao.taxaE6, fonteTs: cotacao.fonteTs, estado: cotacao.estado } } as T & { cambio?: RetratoCambio };
}
