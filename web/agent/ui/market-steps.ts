import type { Address, Hex } from "viem";
import type { MarketIntent, MarketStep } from "@/agent/guards/intent";
import { planAccept, planBuy, planCancel, planSell } from "@/agent/tools/propose/market";
import { realReadDeps, type ReadDeps } from "@/agent/tools/read/deps";
import { sendMarketAction, simulateMarketAction } from "@/lib/contracts/market";
import { explain } from "@/lib/explain";
import { personaAddress, type PersonaId } from "@/lib/personas";
import type { ProposalState } from "./proposal-machine";
import { MARKET, publicClient } from "@/lib/contracts/clients";
import { SecondaryMarketAbi } from "@/lib/generated/abis";
import { evaluateAcceptance } from "@/agent/tools/read/market";

export function marketStepKey(intent: MarketIntent, stepId: string, account: Address): string {
  return JSON.stringify([intent.chainId, intent.fundIndex, account.toLowerCase(), intent.op, stepId, intent.steps.map(step => [step.id, step.action, Object.keys(step.args).sort().map(key => [key, step.args[key]])])]);
}

export function nextActionableStep(steps: MarketStep[], states: ProposalState[]): number | null {
  for (let index = 0; index < steps.length; index++) {
    const phase = states[index]?.phase ?? "idle";
    if (phase === "success") continue;
    return ["failed", "reverted", "stale"].includes(phase) ? null : index;
  }
  return null;
}

export type RevalidateResult = { ok: true; skip?: false } | { ok: true; skip: true; message: string } | { ok: false; message: string; allowanceShort?: true };
const changed = (): RevalidateResult => ({ ok: false, message: "Os valores mudaram; peça de novo." });

export async function revalidateMarketStep(intent: MarketIntent, step: MarketStep, deps: ReadDeps = realReadDeps): Promise<RevalidateResult> {
  try {
    const freshDeps = { ...deps, market: deps.freshMarket };
    const ctx = { route: "/", address: intent.from };
    let result: Awaited<ReturnType<typeof planSell>>;
    if (intent.op === "sell" || intent.op === "buy") {
      const creation = intent.steps.find(item => item.action === (intent.op === "sell" ? "createSell" : "createBuy"));
      if (!creation || !intent.summary.validity) return changed();
      result = await (intent.op === "sell" ? planSell : planBuy)(freshDeps, ctx, { fundIndex: intent.fundIndex, quantity: creation.args.qty, price: "mercado", validity: intent.summary.validity }, { fixedPrice: BigInt(creation.args.price) });
    } else if (intent.op === "cancel") {
      result = await planCancel(freshDeps, ctx, { fundIndex: intent.fundIndex, id: intent.steps.find(item => item.action === "cancel")?.args.id });
    } else if (intent.op === "accept") {
      const accept = intent.steps.find(item => item.action === "accept");
      if (!accept) return changed();
      result = await planAccept(freshDeps, ctx, { fundIndex: intent.fundIndex, id: accept.args.id }, { original: { maxBuyerPays: BigInt(accept.args.maxBuyerPays), minSellerReceives: BigInt(accept.args.minSellerReceives) } });
    } else return changed();
    if (result.status === "rejected") return { ok: false, message: result.reason === "Preço fora da banda permitida." ? "O NAV mudou; peça de novo." : result.reason };
    if (step.action === "accept" && intent.steps.some(item => item.action === "fundApprove" || item.action === "usdApprove") && result.intent.steps.some(item => item.action === "fundApprove" || item.action === "usdApprove")) return { ok: false, message: "A autorização ainda não cobre o aceite.", allowanceShort: true };
    const next = result.intent.steps.find(item => item.action === step.action);
    if (!next && ((intent.op === "sell" && step.action === "fundApprove") || (intent.op === "buy" && step.action === "usdApprove") || (intent.op === "accept" && (step.action === "fundApprove" || step.action === "usdApprove")))) return { ok: true, skip: true, message: "Dispensado: a autorização já cobre as suas ofertas." };
    if (!next) return changed();
    const keys = Object.keys(step.args).sort();
    const nextKeys = Object.keys(next.args).sort();
    if (keys.length !== nextKeys.length || keys.some((key, i) => key !== nextKeys[i] || step.args[key] !== next.args[key])) return changed();
    return { ok: true };
  } catch { return { ok: false, message: "Não foi possível verificar." }; }
}

function stepValues(step: MarketStep, now: () => number) {
  const args = step.args;
  return step.action === "createSell" || step.action === "createBuy"
    ? { qty: BigInt(args.qty), price: BigInt(args.price), expiresAt: BigInt(Math.floor(now() / 1000)) + BigInt(args.validitySecs) }
    : step.action === "accept"
      ? { id: BigInt(args.id), maxBuyerPays: BigInt(args.maxBuyerPays), minSellerReceives: BigInt(args.minSellerReceives) }
      : step.action === "cancel" ? { id: BigInt(args.id) } : { amount: BigInt(args.amount) };
}

export class AcceptanceRefusal extends Error {
  constructor(message: string, public readonly key?: string) { super(message); }
}

export async function simulateAfterApproval<T>(afterApproval: boolean, simulate: () => Promise<T>, wait: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 2000))): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await simulate(); }
    catch (error) {
      if (!afterApproval || attempt >= 2 || !(error instanceof AcceptanceRefusal) || !["SHARES_ALLOWANCE", "FUNDS_ALLOWANCE"].includes(error.key ?? "")) throw error;
      await wait();
    }
  }
}

export async function simulateMarketStep(intent: MarketIntent, step: MarketStep, now: () => number = Date.now, deps: ReadDeps = realReadDeps): Promise<void> {
  if (step.action === "accept") {
    const { id, maxBuyerPays, minSellerReceives } = step.args;
    const { result } = await publicClient().simulateContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "acceptWithLimits", args: [BigInt(id), BigInt(maxBuyerPays), BigInt(minSellerReceives)], account: intent.from });
    if (result === false) {
      let message = "Não foi possível verificar.";
      let refusalKey: string | undefined;
      try {
        const order = await deps.order(BigInt(id));
        if (order) {
          const seller = order.side === 0 ? order.maker : intent.from;
          const buyer = order.side === 0 ? intent.from : order.maker;
          const [market, paused, quote, balance, failures, requirements, time] = await Promise.all([deps.freshMarket(intent.fundIndex), deps.marketPaused(intent.fundIndex), deps.quote(order.id, intent.from), deps.shareBalance(intent.fundIndex, seller), deps.preview(intent.fundIndex, seller, buyer, order.qty), deps.requirements(order, intent.from), deps.blockTime()]);
          const refusal = evaluateAcceptance({ order, market, makerIsYou: order.maker.toLowerCase() === intent.from.toLowerCase(), now: time, paused, quote, balance, failures, requirements }).firstRefusal;
          message = refusal?.message ?? message;
          refusalKey = refusal?.key;
        }
      } catch { /* A leitura não identificou a recusa. */ }
      throw new AcceptanceRefusal(message, refusalKey);
    }
    return;
  }
  await simulateMarketAction(intent.fundIndex, step.action, stepValues(step, now), intent.from);
}

export async function executeMarketStep(intent: MarketIntent, step: MarketStep, persona: PersonaId, handlers: { onHash(hash: Hex): void; onResult(status: "success" | "reverted"): void; onRefused(message: string): void }, now: () => number = Date.now): Promise<void> {
  if (personaAddress(persona).toLowerCase() !== intent.from.toLowerCase()) throw new Error("A conta ativa mudou.");
  const values = stepValues(step, now);
  let success = false;
  const response = await sendMarketAction(intent.fundIndex, persona, step.action, values, (hash, status, label) => {
    if (label) return;
    if (status === "pending") handlers.onHash(hash);
    else if (status === "reverted") handlers.onResult("reverted");
    else success = true;
  });
  if (response.refused.length) handlers.onRefused(explain(Number(response.refused[0].code), response.refused[0].data).mensagem);
  else if (success) handlers.onResult("success");
}
