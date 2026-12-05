import { cotas } from "@/lib/format";
import type { ProposalState } from "../proposal-machine";
import type { AnalyzeOfferResult, OfferView } from "@/agent/tools/read/market";
import type { QuoteView } from "@/lib/market-view";
import { calculationRows, formatUsd } from "@/lib/market-view";
import type { MarketIntent, MarketSummary } from "@/agent/guards/intent";
import type { RecordState } from "../proposal-store";

type MarketTone = "permitido" | "bloqueado" | "pendente" | "desatualizado";
type Analysis = Extract<AnalyzeOfferResult, { status: "ok" }>;

export function acceptanceView(summary: MarketSummary, args: Record<string, string>) {
  const values = [summary.quantity, summary.priceUsd6, summary.spreadUsd6, summary.penaltyUsd6, summary.buyerPaysUsd6, summary.sellerReceivesUsd6, args.maxBuyerPays, args.minSellerReceives];
  if (!values.every(value => typeof value === "string" && /^\d+$/.test(value))) return null;
  const [quantity, price, spread, penalty, buyerPays, sellerReceives, max, min] = values.map(value => BigInt(value!));
  const quote = quoteFromSerialized({ grossUsd6: String(quantity * price), spreadUsd6: String(spread), penaltyUsd6: String(penalty), buyerPaysUsd6: String(buyerPays), sellerReceivesUsd6: String(sellerReceives), treasuryUsd6: String(spread + penalty) });
  if (!quote) return null;
  return { rows: calculationRows(quote), maxBuyerPays: max, minSellerReceives: min, limits: [`Paga no máximo ${formatUsd(max)}`, `Recebe no mínimo ${formatUsd(min)}`] };
}

export function quoteFromSerialized(q: NonNullable<Analysis["quote"]>): QuoteView | null {
  const values = [q.grossUsd6, q.spreadUsd6, q.penaltyUsd6, q.buyerPaysUsd6, q.sellerReceivesUsd6, q.treasuryUsd6];
  if (!values.every(value => typeof value === "string" && /^\d+$/.test(value))) return null;
  const [gross, spread, penalty, buyerPays, sellerReceives, treasuryAmount] = values.map(value => BigInt(value));
  return { gross, spread, penalty, buyerPays, sellerReceives, treasuryAmount };
}

export function offerPremiumLabel(bps: number): string {
  if (!Number.isFinite(bps) || bps === 0) return "0% (igual ao NAV)";
  const amount = (Math.abs(bps) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return bps > 0 ? `${amount}% acima` : `${amount}% abaixo`;
}

export function offerRowTone(offer: OfferView): MarketTone {
  if (offer.state === "Expirada") return "desatualizado";
  if (!offer.inBand || offer.lastRefusal || offer.state === "Cancelada") return "bloqueado";
  return offer.state === "Liquidada" ? "permitido" : "pendente";
}

export function analysisVerdict(result: Analysis): { label: string; tone: MarketTone; detail?: string } {
  if (result.yourRole === "sem carteira") return { label: "Sem carteira ativa", tone: "pendente" };
  if (result.takerApproval) return { label: "Falta sua autorização", tone: "pendente", detail: `As demais verificações passaram. Ao pedir o aceite, a autorização ${result.takerApproval === "tUSD" ? "de tUSD" : "das cotas"} entra como primeiro passo.` };
  if (result.firstRefusal) return { label: "Seria recusada", tone: "bloqueado", detail: result.firstRefusal.message };
  if (result.checks.some(check => check.state === "falhou")) return { label: "Seria recusada", tone: "bloqueado" };
  if (result.wouldSettle === true) return { label: "Seria aceita agora", tone: "permitido" };
  if (result.wouldSettle === false) return { label: "Seria recusada", tone: "bloqueado" };
  return { label: "Não foi possível concluir", tone: "pendente" };
}

export function analysisHeadline(role: Analysis["yourRole"], quote: QuoteView): { label: string; value: bigint } {
  if (role === "comprador") return { label: "Você pagaria", value: quote.buyerPays };
  if (role === "vendedor") return { label: "Você receberia", value: quote.sellerReceives };
  return { label: "Valor bruto da oferta", value: quote.gross };
}

export function analysisSummary(checks: Analysis["checks"]): string {
  const ok = checks.filter(check => check.state === "ok").length;
  return `${ok} de ${checks.length} verificações ok`;
}

export function offersCount(total: number): string {
  if (total === 0) return "Nenhuma oferta aberta.";
  return total === 1 ? "1 oferta aberta." : `${total} ofertas abertas.`;
}

export function previewTitle(quantity: string, symbol: string, recipient: string): string {
  return `${quantity} ${quantity === "1" ? "cota" : "cotas"} de ${symbol} → ${recipient}`;
}

export function sourceLabel(id: string, source?: { contract?: string; name?: string }): string {
  if (id.startsWith("rule.")) return `Regra: ${source?.name ?? id.slice(5).replaceAll("-", " ")}`;
  if (id.startsWith("risk.")) return "Risco conhecido da demo";
  if (source?.contract && source.name) return `${source.contract}: ${source.name}`;
  return source?.name ?? id;
}

/** Gas em testnet é minúsculo: dois algarismos significativos bastam e nunca viram zero. */
export function formatGas(wei: bigint, symbol: string): string {
  return `≈ ${(Number(wei) / 1e18).toLocaleString("pt-BR", { maximumSignificantDigits: 2 })} ${symbol}`;
}

export function emptyOffersMessage(limitNote: string | null): string {
  return `Nenhuma oferta aberta na janela consultada.${limitNote ? ` ${limitNote}` : ""}`;
}

type StatusInput = { phase: ProposalState["phase"]; consumed: boolean; active: boolean; expired: boolean; locked: boolean; hasFailure: boolean; keyMatches: boolean; blocked?: boolean };
type StatusView = { label: string; variant: "permitido" | "bloqueado" | "pendente" | "desatualizado" | "neutro" };

export function marketOverallStatusView(active: boolean, matches: boolean, index: number | null, states: ProposalState[], expired = false): StatusView {
  if (index === null && states.every(state => state.phase === "success")) return { label: "Concluída", variant: "permitido" };
  // Com algo já enviado, o andamento da transação vale mais que "substituída" ou "conta trocada".
  const sent = states.some(state => state.sent);
  if (!sent && !active) return { label: "Substituída", variant: "desatualizado" };
  if (!sent && !matches) return { label: "Desatualizada", variant: "desatualizado" };
  if (expired || states.some(state => state.phase === "stale" && state.message === "Proposta expirada, peça de novo.")) return { label: "Expirada", variant: "desatualizado" };
  if (index === null && states.some(state => ["failed", "reverted", "stale"].includes(state.phase))) return { label: "Não concluída", variant: "bloqueado" };
  return states.some(state => state.sent) ? { label: "Em andamento", variant: "pendente" } : { label: "Aguardando você", variant: "pendente" };
}

export function marketTitle(intent: MarketIntent): string {
  const { summary } = intent;
  if (intent.op === "cancel") return `Cancelar oferta #${summary.orderId}`;
  if (intent.op === "accept") return `Aceitar oferta #${summary.orderId}`;
  const action = intent.op === "sell" ? "Vender" : "Comprar";
  const price = summary.priceUsd6 && /^\d+$/.test(summary.priceUsd6) ? ` a ${formatUsd(BigInt(summary.priceUsd6))}` : "";
  return `${action} ${summary.quantity} ${summary.symbol}${price}${price ? " por cota" : ""}`;
}

export function confirmLabel(position: number, total: number): string { return total === 1 ? "Confirmar" : `Confirmar passo ${position + 1}`; }

export function stepHeading(position: number, total: number, title: string): string { return total === 1 ? title : `${position + 1} de ${total} — ${title}`; }

export function stepStatusView(state: ProposalState, blocked: boolean, waitingFor?: number, expired = false): StatusView {
  if (expired && !state.sent && state.phase === "ready") return { label: "Expirado", variant: "desatualizado" };
  if (state.phase === "success") return { label: state.sent ? "Confirmado" : "Dispensado", variant: "permitido" };
  if (blocked && !state.sent && (state.phase === "idle" || state.phase === "simulating" || state.phase === "ready")) return waitingFor !== undefined ? { label: `Aguarda o passo ${waitingFor}`, variant: "neutro" } : { label: "Bloqueado", variant: "bloqueado" };
  const views: Record<Exclude<ProposalState["phase"], "success">, StatusView> = {
    idle: { label: "Aguardando", variant: "pendente" },
    simulating: { label: "Simulando", variant: "pendente" },
    ready: { label: "Pronto", variant: "permitido" },
    sending: { label: "Enviando", variant: "pendente" },
    pending: { label: "Enviado", variant: "pendente" },
    reverted: { label: "Revertido", variant: "bloqueado" },
    failed: { label: "Falhou", variant: "bloqueado" },
    stale: { label: "Desatualizado", variant: "desatualizado" },
  };
  return views[state.phase];
}

export function marketTotal(op: MarketIntent["op"], summary: MarketSummary, role: string | null, acceptance: { maxBuyerPays: bigint; minSellerReceives: bigint } | null): { label: string; usd6: bigint; note?: string } | null {
  const digits = (value?: string): value is string => !!value && /^\d+$/.test(value);
  if (op === "accept") {
    if (!acceptance || (role !== "Comprador" && role !== "Vendedor")) return null;
    return role === "Comprador" ? { label: "Você paga no máximo", usd6: acceptance.maxBuyerPays } : { label: "Você recebe no mínimo", usd6: acceptance.minSellerReceives };
  }
  if (op === "cancel" || !digits(summary.quantity) || !digits(summary.priceUsd6)) return null;
  if (op === "buy" && digits(summary.buyerPaysUsd6)) return { label: "Você paga se a oferta for aceita", usd6: BigInt(summary.buyerPaysUsd6), note: "Estimativa com o spread de hoje." };
  return { label: "Valor bruto da oferta", usd6: BigInt(summary.quantity) * BigInt(summary.priceUsd6), note: "Quantidade × preço. Taxas são calculadas quando alguém aceitar." };
}

export function approvalNotice(summary: MarketSummary): string | null {
  if (!summary.approvalAmount || !summary.approvalToken) return null;
  return `Autoriza ${summary.approvalToken === "tUSD" ? formatUsd(BigInt(summary.approvalAmount)) : cotas(summary.approvalAmount)} ao mercado; o valor soma as suas outras ofertas abertas.`;
}

export function restoredProposalView(): { message: string } {
  return { message: "Não foi possível recuperar o resultado desta proposta. Confira o histórico antes de pedir de novo." };
}

export function restoredProposalState(records: RecordState[]): boolean {
  return records.some(record => record.consumed || !!record.state.hash || record.entries.length > 0);
}

export function proposalStatusView({ phase, consumed, active, expired, locked, keyMatches, blocked }: StatusInput): StatusView {
  if (!consumed && !active) return { label: "Substituída", variant: "desatualizado" };
  if (!consumed && expired) return { label: "Expirada", variant: "desatualizado" };
  if (!consumed && !keyMatches) return { label: "Desatualizada", variant: "desatualizado" };
  if (!consumed && locked && phase === "ready") return { label: "Enviando", variant: "pendente" };
  if (!consumed && blocked && phase === "failed") return { label: "Bloqueada", variant: "bloqueado" };
  const views: Record<ProposalState["phase"], StatusView> = {
    idle: { label: "Simulando", variant: "pendente" },
    simulating: { label: "Simulando", variant: "pendente" },
    ready: { label: "Pronta", variant: "permitido" },
    sending: { label: "Enviando", variant: "pendente" },
    pending: { label: "Enviando", variant: "pendente" },
    success: { label: "Confirmada", variant: "permitido" },
    reverted: { label: "Revertida", variant: "bloqueado" },
    failed: { label: "Falhou", variant: "bloqueado" },
    stale: { label: "Desatualizada", variant: "desatualizado" },
  };
  return views[phase];
}

export function ruleListMode({ phase, active, keyMatches, chainMatches, consumed, locked, hasRows }: { phase: ProposalState["phase"]; active: boolean; keyMatches: boolean; chainMatches: boolean; consumed: boolean; locked: boolean; hasRows: boolean }): "loading" | "rows" | "unavailable" {
  if (hasRows) return "rows";
  if (phase === "simulating" || (phase === "idle" && active && keyMatches && chainMatches && !consumed && !locked)) return "loading";
  return "unavailable";
}

export function proposalTitle(quantity: string, fund: string): string {
  return `Enviar ${quantity} ${quantity === "1" ? "cota" : "cotas"} do ${fund}`;
}

export function formatCountdown(expiresAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function abbreviateAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
