import { isAddress, type Address } from "viem";
import { fundAddress } from "@/lib/contracts/clients";
import type { MarketOrder } from "@/lib/contracts/market";
import { CODES, explain } from "@/lib/explain";
import { isPriceInBand, offerState, priceBand } from "@/lib/market-view";
import type { PublicMarket, ReadDeps } from "./deps";

type Unverified = { status: "unverified"; message: "Não foi possível verificar." | "Entrada inválida." };
const invalid: Unverified = { status: "unverified", message: "Entrada inválida." };
const unverified: Unverified = { status: "unverified", message: "Não foi possível verificar." };
export type OfferView = { id: string; fundIndex: number; side: "venda" | "compra"; qty: string; priceUsd6: string; premiumBps: number; inBand: boolean; expiresAt: number; state: "Aberta" | "Liquidada" | "Cancelada" | "Expirada"; lastRefusal: { code: number; name: string } | null; makerIsYou: boolean };
export type ListOffersResult = { status: "ok"; fundIndex: number; asOf: number; reference: { navUsd6: string; navFresh: boolean; paused: boolean; bandBps: number; bandMinUsd6: string; bandMaxUsd6: string; spreadBps: number; penaltyBps: number }; offers: OfferView[]; total: number; truncated: boolean; scanned: number; limitNote: string | null } | Unverified;
type Check = { key: string; state: "ok" | "falhou" | "nao_avaliado"; message: string };
export type AnalyzeOfferResult = { status: "ok"; asOf: number; offer: OfferView; quote: { grossUsd6: string; spreadUsd6: string; penaltyUsd6: string; buyerPaysUsd6: string; sellerReceivesUsd6: string; treasuryUsd6: string } | null; quoteFor: string | null; yourRole: "comprador" | "vendedor" | "criador" | "sem carteira"; firstRefusal: { key: string; message: string } | null; checks: Check[]; wouldSettle: boolean | null; nextSteps: string[]; takerApproval?: "tUSD" | "cotas" } | Unverified;

export function premiumBps(price: bigint, nav: bigint): number { if (nav === 0n) throw new Error("NAV zero"); return Number((price - nav) * 10000n / nav); }
const same = (a: string, b?: string) => !!b && a.toLowerCase() === b.toLowerCase();
function view(order: MarketOrder, fundIndex: number, market: Omit<PublicMarket, "paused">, address?: string): OfferView {
  const state = order.status === 0 && Math.floor(Date.now() / 1000) > Number(order.expiresAt) ? "Expirada" : offerState(order.status);
  return { id: String(order.id), fundIndex, side: order.side === 0 ? "venda" : "compra", qty: String(order.qty), priceUsd6: String(order.price), premiumBps: premiumBps(order.price, market.nav.usd6), inBand: isPriceInBand(order.price, market.nav.usd6, market.bandBps), expiresAt: Number(order.expiresAt), state, lastRefusal: order.refusal ? { code: order.refusal.code, name: explain(order.refusal.code, order.refusal.data).name } : null, makerIsYou: same(order.maker, address) };
}
async function deadline<T>(fn: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([fn(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Prazo excedido")), 8000); })]); }
  finally { if (timer) clearTimeout(timer); }
}
async function validFund(deps: ReadDeps, fund: number) { return Number.isInteger(fund) && (await deps.catalog()).some((item) => item.index === fund); }

type AcceptanceArgs = {
  order: MarketOrder; market: Omit<PublicMarket, "paused">; makerIsYou: boolean; now: number;
  paused: boolean | null; quote: Awaited<ReturnType<ReadDeps["quote"]>> | null;
  balance: bigint | null; failures: Awaited<ReturnType<ReadDeps["preview"]>> | null;
  requirements: Awaited<ReturnType<ReadDeps["requirements"]>> | null;
};
export function evaluateAcceptance(args: AcceptanceArgs, opts?: { assumeAllowances?: boolean | "taker" }): { checks: Check[]; firstRefusal: { key: string; message: string } | null } {
  const { order, market, makerIsYou, now, paused, quote, balance, failures, requirements: req } = args;
  const checks: Check[] = [];
  let firstRefusal: { key: string; message: string } | null = null;
  let stopped = false;
  const check = (key: string, failure: boolean | null, code?: number, data: bigint = 0n, text = "Verificação concluída.", ctx?: { bandBps?: bigint }) => {
    const message = failure ? (code === undefined ? text : explain(code, data, ctx).mensagem) : "Verificação concluída.";
    if (stopped || failure === null) { stopped = true; checks.push({ key, state: "nao_avaliado", message: "Não avaliado." }); }
    else if (failure) { stopped = true; firstRefusal = { key, message }; checks.push({ key, state: "falhou", message }); }
    else checks.push({ key, state: "ok", message });
  };
  check("MAKER", makerIsYou, undefined, 0n, "Quem criou a oferta não pode aceitá-la.");
  check("OFFER_NOT_OPEN", order.status !== 0 && order.status !== 3, CODES.OFFER_NOT_OPEN);
  check("OFFER_EXPIRED", order.status === 3 || now > Number(order.expiresAt), CODES.OFFER_EXPIRED);
  check("PAUSED", paused, CODES.PAUSED);
  check("ORACLE_STALE", !market.nav.fresh, CODES.ORACLE_STALE, BigInt(Math.max(0, now - Number(market.nav.timestamp))));
  check("PRICE_OUT_OF_BAND", !isPriceInBand(order.price, market.nav.usd6, market.bandBps), CODES.PRICE_OUT_OF_BAND, market.nav.usd6, undefined, { bandBps: market.bandBps });
  check("INSUFFICIENT_SHARES", balance === null ? null : balance < order.qty, CODES.INSUFFICIENT_SHARES, balance ?? 0n);
  const failure = failures?.[0];
  check("COMPLIANCE", failures === null ? null : !!failure, failure?.code, failure?.data);
  check("SHARES_ALLOWANCE", opts?.assumeAllowances === true || (opts?.assumeAllowances === "taker" && order.side === 1) ? false : req ? req.shareAllowance < order.qty : null, CODES.SHARES_ALLOWANCE, req?.shareAllowance);
  check("INSUFFICIENT_FUNDS", req && quote ? req.buyerBalance < quote.buyerPays : null, CODES.INSUFFICIENT_FUNDS, req?.buyerBalance);
  check("FUNDS_ALLOWANCE", opts?.assumeAllowances === true || (opts?.assumeAllowances === "taker" && order.side === 0) ? false : req && quote ? req.buyerAllowance < quote.buyerPays : null, CODES.FUNDS_ALLOWANCE, req?.buyerAllowance);
  return { checks, firstRefusal };
}

export async function listOffersTool(deps: ReadDeps, ctx: { address?: string }, a: { fundIndex: number; side?: "venda" | "compra" }): Promise<ListOffersResult> {
  try { return await deadline<ListOffersResult>(async () => {
    if (!(await validFund(deps, a.fundIndex)) || (a.side !== undefined && a.side !== "venda" && a.side !== "compra")) return invalid;
    const market = await deps.market!(a.fundIndex);
    const offers = market.orders.map((o) => view(o, a.fundIndex, market, ctx.address)).filter((o) => o.state === "Aberta" && (!a.side || o.side === a.side));
    offers.sort((a, b) => a.side !== b.side ? (a.side === "venda" ? -1 : 1) : BigInt(a.priceUsd6) === BigInt(b.priceUsd6) ? 0 : (BigInt(a.priceUsd6) < BigInt(b.priceUsd6) ? -1 : 1) * (a.side === "venda" ? 1 : -1));
    const shown = a.side ? offers.slice(0, 10) : [...offers.filter((o) => o.side === "venda").slice(0, 5), ...offers.filter((o) => o.side === "compra").slice(0, 5)];
    const band = priceBand(market.nav.usd6, market.bandBps);
    return { status: "ok", fundIndex: a.fundIndex, asOf: market.asOf, reference: { navUsd6: String(market.nav.usd6), navFresh: market.nav.fresh, paused: market.paused, bandBps: Number(market.bandBps), bandMinUsd6: String(band.minimum), bandMaxUsd6: String(band.maximum), spreadBps: market.spreadBps, penaltyBps: market.penaltyBps }, offers: shown, total: offers.length, truncated: shown.length < offers.length, scanned: market.scanned, limitNote: market.scanned === 50 ? "possível existirem ofertas mais antigas fora da janela" : null };
  }); } catch { return unverified; }
}

export async function analyzeOfferTool(deps: ReadDeps, ctx: { address?: string }, a: { fundIndex: number; id: string }): Promise<AnalyzeOfferResult> {
  if (!/^[1-9]\d{0,17}$/.test(a.id) || (ctx.address !== undefined && !isAddress(ctx.address))) return invalid;
  try { return await deadline<AnalyzeOfferResult>(async () => {
    if (!(await validFund(deps, a.fundIndex))) return invalid;
    const [market, order] = await Promise.all([deps.marketPublic(a.fundIndex), deps.order(BigInt(a.id))]);
    if (!order) return unverified;
    if (!same(order.fund, fundAddress(a.fundIndex))) return invalid;
    const historical = market.orders.find((item) => item.id === order.id)?.refusal ?? order.refusal;
    const offer = view({ ...order, refusal: historical }, a.fundIndex, market, ctx.address);
    const base = { status: "ok" as const, asOf: Date.now(), offer, quote: null, quoteFor: null, yourRole: "sem carteira" as const, firstRefusal: null, checks: [] as Check[], wouldSettle: null, nextSteps: ["A análise é uma estimativa e não garante o aceite."] };
    if (!ctx.address) return base;
    const taker = ctx.address as Address;
    const role = offer.makerIsYou ? "criador" : order.side === 0 ? "comprador" : "vendedor";
    const seller = order.side === 0 ? order.maker : taker;
    const buyer = order.side === 0 ? taker : order.maker;
    const [pausedResult, quoteResult, balanceResult, previewResult, requirementsResult] = await Promise.allSettled([
      deps.marketPaused(a.fundIndex), deps.quote(order.id, taker), deps.shareBalance(a.fundIndex, seller),
      deps.preview(a.fundIndex, seller, buyer, order.qty), deps.requirements(order, taker),
    ] as const);
    const missing = [pausedResult, quoteResult, balanceResult, previewResult, requirementsResult].some((result) => result.status === "rejected");
    const quote = quoteResult.status === "fulfilled" ? quoteResult.value : null;
    const input: AcceptanceArgs = { order, market, makerIsYou: offer.makerIsYou, now: Math.floor(Date.now() / 1000), paused: pausedResult.status === "fulfilled" ? pausedResult.value : null, quote, balance: balanceResult.status === "fulfilled" ? balanceResult.value : null, failures: previewResult.status === "fulfilled" ? previewResult.value : null, requirements: requirementsResult.status === "fulfilled" ? requirementsResult.value : null };
    let { checks, firstRefusal } = evaluateAcceptance(input);
    // A autorização de quem aceita é o passo 1 do próprio aceite: se só ela falta, não é uma recusa definitiva.
    const takerKey = order.side === 0 ? "FUNDS_ALLOWANCE" : "SHARES_ALLOWANCE";
    let takerApproval: "tUSD" | "cotas" | undefined;
    if (!missing && !offer.makerIsYou && firstRefusal?.key === takerKey) {
      const assumed = evaluateAcceptance(input, { assumeAllowances: "taker" });
      if (!assumed.firstRefusal && assumed.checks.every((c) => c.state === "ok")) {
        takerApproval = order.side === 0 ? "tUSD" : "cotas";
        const own = checks.find((c) => c.key === takerKey)!;
        checks = assumed.checks.map((c) => c.key === takerKey ? own : c);
      }
    }
    return { ...base, yourRole: role, quote: quote ? { grossUsd6: String(quote.gross), spreadUsd6: String(quote.spread), penaltyUsd6: String(quote.penalty), buyerPaysUsd6: String(quote.buyerPays), sellerReceivesUsd6: String(quote.sellerReceives), treasuryUsd6: String(quote.treasuryAmount) } : null, quoteFor: quote ? taker : null, checks, firstRefusal, wouldSettle: firstRefusal ? false : missing ? null : checks.every((c) => c.state === "ok"), ...(takerApproval ? { takerApproval, nextSteps: ["Falta só a autorização de quem aceita; ao pedir o aceite, ela entra como primeiro passo.", ...base.nextSteps] } : {}) };
  }); } catch { return unverified; }
}
