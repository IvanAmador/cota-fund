import { z } from "zod";
import type { Address } from "viem";
import type { AgentContext } from "@/agent/guards/request-validation";
import type { MarketIntent, MarketStep } from "@/agent/guards/intent";
import { DEVIATION_LIMIT_BPS, priceFromNav, validitySeconds } from "@/agent/guards/market-intent";
import { chain } from "@/lib/chain";
import { fundAddress } from "@/lib/contracts/clients";
import { acceptApprovalPlan, buyerPays, isOpenNow, offerApprovalPlan, OPEN_ORDERS_CAP } from "@/lib/market-allowance";
import { isPriceInBand } from "@/lib/market-view";
import type { ReadDeps } from "../read/deps";
import { evaluateAcceptance } from "../read/market";

export const marketOfferSchema = z.object({ fundIndex: z.number().int().min(0), quantity: z.string(), price: z.union([z.literal("mercado"), z.object({ deviationBps: z.number().int() }).strict()]), validity: z.enum(["1h", "24h", "7d"]).default("24h") }).strict();
const cancelSchema = z.object({ fundIndex: z.number().int(), id: z.string().regex(/^[1-9]\d{0,17}$/) }).strict();
type PlanOptions = { fixedPrice?: bigint };
type Result = { status: "proposal"; intent: MarketIntent } | { status: "rejected"; reason: string };
const reject = (reason: string): Result => ({ status: "rejected", reason });

async function planOffer(side: "sell" | "buy", deps: ReadDeps, ctx: AgentContext, input: unknown, opts?: PlanOptions): Promise<Result> {
  if (!ctx.address) return reject("Informe a carteira ativa.");
  try {
    const parsed = marketOfferSchema.safeParse(input);
    if (!parsed.success) return reject("Entrada inválida.");
    const { fundIndex, quantity, price: requestedPrice, validity } = parsed.data;
    if (requestedPrice !== "mercado" && Math.abs(requestedPrice.deviationBps) > DEVIATION_LIMIT_BPS) return reject("Entrada inválida.");
    const catalog = await deps.catalog();
    const fund = catalog.find(item => item.index === fundIndex);
    if (!fund) return reject("Fundo inválido.");
    if (!/^[1-9]\d{0,17}$/.test(quantity)) return reject("Quantidade inválida.");
    const from = ctx.address as Address;
    const qty = BigInt(quantity);
    if (side === "sell") {
      const wallet = await deps.wallet(fundIndex, from);
      if (qty > wallet.released) return reject("Quantidade maior que o saldo liberado; as demais cotas podem estar em carência.");
    }
    if (await deps.marketPaused(fundIndex)) return reject("Fundo pausado no mercado.");
    const market = await deps.freshMarket(fundIndex);
    if (!market.nav.fresh) return reject("NAV desatualizado; peça ao operador para renovar o NAV (tela do Oráculo) e tente de novo.");
    const nav = market.nav.usd6;
    if (nav <= 0n) return reject("Não foi possível verificar.");
    const price = opts?.fixedPrice ?? priceFromNav(nav, requestedPrice === "mercado" ? 0 : requestedPrice.deviationBps);
    if (!isPriceInBand(price, nav, market.bandBps)) return reject("Preço fora da banda permitida.");
    const [orders, allowance, now] = await Promise.all([deps.openOrdersOf(from), deps.allowances(fundIndex, from), deps.blockTime()]);
    if (orders.filter(order => isOpenNow(order, now)).length > OPEN_ORDERS_CAP) return reject("Você tem ofertas demais abertas; cancele algumas ou use a tela /mercado.");
    const pays = buyerPays(qty * price, market.spreadBps);
    if (side === "buy" && allowance.usdBalance < pays) return reject("Saldo de tUSD insuficiente para esta oferta.");
    const { required, needsApproval: approval } = offerApprovalPlan({ side, fund: fundAddress(fundIndex), qty, price, open: orders, spreadBps: market.spreadBps, allowance: side === "sell" ? allowance.shareAllowance : allowance.usdAllowance, nowSec: now });
    const steps: MarketStep[] = [];
    if (approval) steps.push(side === "sell" ? { id: "fundApprove", action: "fundApprove", label: "Aprovar cotas", args: { amount: String(required) } } : { id: "usdApprove", action: "usdApprove", label: "Aprovar tUSD", args: { amount: String(required) } });
    steps.push(side === "sell" ? { id: "createSell", action: "createSell", label: "Criar oferta de venda", args: { qty: quantity, price: String(price), validitySecs: String(validitySeconds(validity)) } } : { id: "createBuy", action: "createBuy", label: "Criar oferta de compra", args: { qty: quantity, price: String(price), validitySecs: String(validitySeconds(validity)) } });
    return { status: "proposal", intent: { kind: "market", op: side, chainId: chain.id, fundIndex, from, steps, summary: { symbol: fund.symbol, navUsd6: String(nav), quantity, priceUsd6: String(price), premiumBps: Number((price - nav) * 10000n / nav), validity, ...(side === "buy" ? { buyerPaysUsd6: String(pays), approvalToken: "tUSD" as const } : {}), ...(approval ? { approvalAmount: String(required), approvalToken: side === "sell" ? "cotas" as const : "tUSD" as const } : {}) }, plannedAt: Date.now() } };
  } catch { return reject("Não foi possível verificar."); }
}

export const planSell = (deps: ReadDeps, ctx: AgentContext, input: unknown, opts?: PlanOptions): Promise<Result> => planOffer("sell", deps, ctx, input, opts);
export const planBuy = (deps: ReadDeps, ctx: AgentContext, input: unknown, opts?: PlanOptions): Promise<Result> => planOffer("buy", deps, ctx, input, opts);

export async function planCancel(deps: ReadDeps, ctx: AgentContext, input: unknown): Promise<Result> {
  if (!ctx.address) return reject("Informe a carteira ativa.");
  try {
    const parsed = cancelSchema.safeParse(input);
    if (!parsed.success) return reject("Entrada inválida.");
    const { fundIndex, id } = parsed.data;
    const fund = (await deps.catalog()).find(item => item.index === fundIndex);
    if (!fund) return reject("Fundo inválido.");
    const from = ctx.address as Address;
    const order = await deps.order(BigInt(id));
    if (!order || order.fund.toLowerCase() !== fundAddress(fundIndex).toLowerCase()) return reject("Oferta não encontrada.");
    if (order.maker.toLowerCase() !== from.toLowerCase()) return reject("Só o criador pode cancelar esta oferta.");
    if (order.status !== 0 || BigInt(await deps.blockTime()) > order.expiresAt) return reject("A oferta não está aberta.");
    return { status: "proposal", intent: { kind: "market", op: "cancel", chainId: chain.id, fundIndex, from, steps: [{ id: "cancel", action: "cancel", label: "Cancelar oferta", args: { id } }], summary: { symbol: fund.symbol, navUsd6: "0", orderId: id, side: order.side === 0 ? "venda" : "compra", quantity: String(order.qty), priceUsd6: String(order.price) }, plannedAt: Date.now() } };
  } catch { return reject("Não foi possível verificar."); }
}

export async function planAccept(deps: ReadDeps, ctx: AgentContext, input: unknown, opts?: { original?: { maxBuyerPays: bigint; minSellerReceives: bigint } }): Promise<Result> {
  if (!ctx.address) return reject("Informe a carteira ativa.");
  try {
    const parsed = cancelSchema.safeParse(input);
    if (!parsed.success) return reject("Entrada inválida.");
    const { fundIndex, id } = parsed.data;
    const fund = (await deps.catalog()).find(item => item.index === fundIndex);
    if (!fund) return reject("Fundo inválido.");
    const from = ctx.address as Address;
    const order = await deps.order(BigInt(id));
    if (!order || order.fund.toLowerCase() !== fundAddress(fundIndex).toLowerCase()) return reject("Oferta não encontrada.");
    const seller = order.side === 0 ? order.maker : from;
    const buyer = order.side === 0 ? from : order.maker;
    const [market, paused, quote, balance, failures, requirements, open, allowance, now] = await Promise.all([
      deps.freshMarket(fundIndex), deps.marketPaused(fundIndex), deps.quote(order.id, from), deps.shareBalance(fundIndex, seller),
      deps.preview(fundIndex, seller, buyer, order.qty), deps.requirements(order, from), deps.openOrdersOf(from), deps.allowances(fundIndex, from), deps.blockTime(),
    ]);
    const evaluated = evaluateAcceptance({ order, market, makerIsYou: order.maker.toLowerCase() === from.toLowerCase(), now, paused, quote, balance, failures, requirements }, { assumeAllowances: "taker" });
    if (evaluated.firstRefusal) return reject(evaluated.firstRefusal.key === "ORACLE_STALE" ? "NAV desatualizado; peça ao operador para renovar o NAV (tela do Oráculo) e tente de novo." : evaluated.firstRefusal.message);
    if (evaluated.checks.some(check => check.state !== "ok")) return reject("Não foi possível verificar.");
    if (opts?.original && (quote.buyerPays > opts.original.maxBuyerPays || quote.sellerReceives < opts.original.minSellerReceives)) return reject("A cotação mudou; peça de novo.");
    const buying = order.side === 0;
    const { required, needsApproval: approval } = acceptApprovalPlan({ buying, fund: fundAddress(fundIndex), qty: order.qty, buyerPays: quote.buyerPays, open, spreadBps: market.spreadBps, allowance: buying ? allowance.usdAllowance : allowance.shareAllowance, nowSec: now });
    const steps: MarketStep[] = [];
    if (approval) steps.push(buying ? { id: "usdApprove", action: "usdApprove", label: "Aprovar tUSD", args: { amount: String(required) } } : { id: "fundApprove", action: "fundApprove", label: "Aprovar cotas", args: { amount: String(required) } });
    steps.push({ id: "accept", action: "accept", label: "Aceitar oferta", args: { id, maxBuyerPays: String(opts?.original?.maxBuyerPays ?? quote.buyerPays), minSellerReceives: String(opts?.original?.minSellerReceives ?? quote.sellerReceives) } });
    return { status: "proposal", intent: { kind: "market", op: "accept", chainId: chain.id, fundIndex, from, steps, summary: { symbol: fund.symbol, navUsd6: String(market.nav.usd6), orderId: id, quantity: String(order.qty), priceUsd6: String(order.price), spreadUsd6: String(quote.spread), penaltyUsd6: String(quote.penalty), buyerPaysUsd6: String(quote.buyerPays), sellerReceivesUsd6: String(quote.sellerReceives), ...(approval ? { approvalAmount: String(required), approvalToken: buying ? "tUSD" as const : "cotas" as const } : {}) }, plannedAt: Date.now() } };
  } catch { return reject("Não foi possível verificar."); }
}

export const proposeSellTool = (deps: ReadDeps, ctx: AgentContext, input: unknown): Promise<Result> => planSell(deps, ctx, input);
export const proposeBuyTool = (deps: ReadDeps, ctx: AgentContext, input: unknown): Promise<Result> => planBuy(deps, ctx, input);
export const proposeCancelTool = (deps: ReadDeps, ctx: AgentContext, input: unknown): Promise<Result> => planCancel(deps, ctx, input);
export const proposeAcceptTool = (deps: ReadDeps, ctx: AgentContext, input: unknown): Promise<Result> => planAccept(deps, ctx, input);
