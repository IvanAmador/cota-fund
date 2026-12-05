export const USD_SCALE = 1_000_000n;

export interface FundOffer<T> { fundIndex: number; fundSymbol: string; order: T }

export function combineFundOffers<T>(funds: readonly { index: number; symbol: string; orders: readonly T[] }[]): FundOffer<T>[] {
  return funds.flatMap((fund) => fund.orders.map((order) => ({ fundIndex: fund.index, fundSymbol: fund.symbol, order })));
}

export interface QuoteView {
  gross: bigint;
  spread: bigint;
  penalty: bigint;
  buyerPays: bigint;
  sellerReceives: bigint;
  treasuryAmount: bigint;
}

export type OfferState = "Aberta" | "Liquidada" | "Expirada" | "Cancelada";

export function parsePrice(input: string): bigint | null {
  const normalized = input.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,6})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole) * USD_SCALE + BigInt(fraction.padEnd(6, "0"));
}

export function formatUsd(value: bigint): string {
  const negativo = value < 0n;
  value = negativo ? -value : value;
  const whole = value / USD_SCALE;
  const fraction = (value % USD_SCALE).toString().padStart(6, "0").slice(0, 2);
  return `${negativo ? "-" : ""}US$ ${whole.toLocaleString("pt-BR")},${fraction}`;
}

export function priceBand(nav: bigint, bandBps: bigint): { minimum: bigint; maximum: bigint } {
  return {
    minimum: nav * (10_000n - bandBps) / 10_000n,
    maximum: nav * (10_000n + bandBps) / 10_000n,
  };
}

export function isPriceInBand(price: bigint, nav: bigint, bandBps: bigint): boolean {
  const band = priceBand(nav, bandBps);
  return price >= band.minimum && price <= band.maximum;
}

/** Diferença do preço da oferta em relação ao NAV atual, em texto; null sem NAV. */
export function formatNavDiff(price: bigint, nav: bigint): string | null {
  if (nav <= 0n) return null;
  const bps = (price - nav) * 10_000n / nav;
  const abs = bps < 0n ? -bps : bps;
  const sign = bps > 0n ? "+" : bps < 0n ? "−" : "";
  return `${sign}${abs / 100n},${(abs % 100n).toString().padStart(2, "0")}% vs. NAV`;
}

export function offerState(status: number): OfferState {
  switch (status) {
    case 0: return "Aberta";
    case 1: return "Liquidada";
    case 2: return "Cancelada";
    case 3: return "Expirada";
    default: return "Cancelada";
  }
}

export function stateSeal(state: OfferState): "permitido" | "bloqueado" | "pendente" | "desatualizado" {
  if (state === "Aberta") return "pendente";
  if (state === "Liquidada") return "permitido";
  if (state === "Cancelada") return "bloqueado";
  return "desatualizado";
}

export function penaltyNote(i: { penaltyBps: number; penaltyAgeSecs: bigint; youngQty: bigint; qty: bigint }): string {
  const rate = (i.penaltyBps / 100).toLocaleString("pt-BR");
  const age = i.penaltyAgeSecs % 3600n === 0n && i.penaltyAgeSecs >= 3600n ? `${i.penaltyAgeSecs / 3600n} h` : i.penaltyAgeSecs % 60n === 0n && i.penaltyAgeSecs >= 60n ? `${i.penaltyAgeSecs / 60n} min` : `${i.penaltyAgeSecs} s`;
  const rule = `${rate}% para cotas com menos de ${age}`;
  return i.youngQty === 0n ? `Nenhuma cota recente: sem penalidade (${rule})` : `${rate}% sobre cotas com menos de ${age}: ${i.youngQty} de ${i.qty} nesta oferta`;
}

/** Reconstrói o cálculo de uma oferta liquidada a partir dos valores do evento Settled. */
export function settlementQuote(qty: bigint, price: bigint, settled: { buyerPays: bigint; sellerReceives: bigint; treasuryAmount: bigint }): QuoteView {
  const gross = qty * price;
  return { gross, spread: settled.buyerPays - gross, penalty: gross - settled.sellerReceives, ...settled };
}

export function hasCalculation(state: OfferState): boolean {
  return state === "Aberta" || state === "Liquidada";
}

/** Oferta do painel de cálculo: a escolhida; sem escolha (ou escolha sem valores), a primeira aberta. */
export function pickOrder<T extends { id: bigint; status: number }>(orders: readonly T[], selectedId?: bigint): T | undefined {
  const firstOpen = orders.find((order) => order.status === 0);
  if (selectedId === undefined) return firstOpen;
  const chosen = orders.find((order) => order.id === selectedId);
  // Não encontrada: o fundo ainda está carregando; não troca por outra oferta.
  if (!chosen) return undefined;
  return hasCalculation(offerState(chosen.status)) ? chosen : firstOpen;
}

export function calculationRows(quote: QuoteView, notes?: { spread?: string; penalty?: string }) {
  return [
    { label: "Valor bruto", value: quote.gross, note: "Quantidade × preço" },
    { label: "Spread", value: quote.spread, note: notes?.spread ?? "Pago pelo comprador" },
    { label: "Comprador paga", value: quote.buyerPays, note: "Bruto + spread", total: true },
    { label: "Penalidade", value: quote.penalty, note: notes?.penalty ?? "Paga pelo vendedor" },
    { label: "Vendedor recebe", value: quote.sellerReceives, note: "Bruto − penalidade", total: true },
    { label: "Tesouraria", value: quote.treasuryAmount, note: "Spread + penalidade" },
  ];
}

export function offerActions(state: OfferState, isMaker: boolean, isSelf: boolean) {
  const canCancel = state === "Aberta" && isMaker;
  const canAccept = state === "Aberta" && !isMaker && !isSelf;
  return { showCalculation: hasCalculation(state), canAccept, canCancel };
}
