import { getAddress, isAddress, zeroAddress, type Address } from "viem";

export type TransferIntent = { kind: "transfer"; fundIndex: number; from: Address; to: Address; quantity: bigint; chainId: number };
export type MarketStep = { id: string; action: "fundApprove" | "usdApprove" | "createSell" | "createBuy" | "cancel" | "accept"; label: string; args: Record<string, string> };
export type MarketSummary = { side?: "venda" | "compra"; symbol: string; navUsd6: string; quantity?: string; priceUsd6?: string; premiumBps?: number; validity?: "1h" | "24h" | "7d"; orderId?: string; spreadUsd6?: string; penaltyUsd6?: string; buyerPaysUsd6?: string; sellerReceivesUsd6?: string; approvalAmount?: string; approvalToken?: "cotas" | "tUSD" };
export type MarketIntent = { kind: "market"; op: "sell" | "buy" | "cancel" | "accept"; chainId: number; fundIndex: number; from: Address; steps: MarketStep[]; summary: MarketSummary; plannedAt: number };
export type AnyIntent = TransferIntent | MarketIntent;
export type SerializedIntent = Omit<TransferIntent, "quantity"> & { quantity: string };
export function validateTransferIntent(raw: unknown, ctx: { from: Address; fundCount: number; released: bigint; chainId: number }): { ok: true; intent: TransferIntent } | { ok: false; reason: string } {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  if (typeof input.fundIndex !== "number" || !Number.isInteger(input.fundIndex) || input.fundIndex < 0 || input.fundIndex >= ctx.fundCount) return { ok: false, reason: "Fundo inválido." };
  if (typeof input.to !== "string" || !isAddress(input.to, { strict: true })) return { ok: false, reason: "Destinatário inválido." };
  const to = getAddress(input.to);
  if (to === zeroAddress) return { ok: false, reason: "Endereço de destino inválido." };
  if (to.toLowerCase() === ctx.from.toLowerCase()) return { ok: false, reason: "O destinatário deve ser diferente da conta ativa." };
  if (typeof input.quantity !== "string" || !/^[1-9]\d{0,17}$/.test(input.quantity)) return { ok: false, reason: "Quantidade inválida." };
  const quantity = BigInt(input.quantity);
  if (quantity > ctx.released) return { ok: false, reason: "Quantidade maior que o saldo liberado; as demais cotas podem estar em carência." };
  return { ok: true, intent: { kind: "transfer", fundIndex: input.fundIndex, from: ctx.from, to, quantity, chainId: ctx.chainId } };
}
