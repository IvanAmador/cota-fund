import type { Address } from "viem";

export const OPEN_ORDERS_CAP = 200;
export type OrderLike = { fund: Address; side: number; qty: bigint; price: bigint; status: number; expiresAt: bigint };

export function buyerPays(gross: bigint, spreadBps: number): bigint {
  return gross + (gross * BigInt(spreadBps) + 9999n) / 10000n;
}

export function isOpenNow(order: OrderLike, nowSec: number): boolean {
  return order.status === 0 && BigInt(nowSec) <= order.expiresAt;
}

export function requiredShareAllowance(open: OrderLike[], fund: Address, extraQty: bigint, nowSec: number): bigint {
  return open.reduce((sum, order) => sum + (order.side === 0 && order.fund.toLowerCase() === fund.toLowerCase() && isOpenNow(order, nowSec) ? order.qty : 0n), extraQty);
}

export function requiredUsdAllowance(open: OrderLike[], spreadBps: number, extraBuyerPays: bigint, nowSec: number): bigint {
  return open.reduce((sum, order) => sum + (order.side === 1 && isOpenNow(order, nowSec) ? buyerPays(order.qty * order.price, spreadBps) : 0n), extraBuyerPays);
}

export function needsApproval(current: bigint, required: bigint): boolean {
  return current < required;
}

export function acceptApprovalPlan(input: { buying: boolean; fund: Address; qty: bigint; buyerPays: bigint; open: OrderLike[]; spreadBps: number; allowance: bigint; nowSec: number }): { required: bigint; needsApproval: boolean } {
  const required = input.buying ? requiredUsdAllowance(input.open, input.spreadBps, input.buyerPays, input.nowSec) : requiredShareAllowance(input.open, input.fund, input.qty, input.nowSec);
  return { required, needsApproval: needsApproval(input.allowance, required) };
}

export function offerApprovalPlan(input: { side: "sell" | "buy"; fund: Address; qty: bigint; price: bigint; open: OrderLike[]; spreadBps: number; allowance: bigint; nowSec: number }): { required: bigint; needsApproval: boolean } {
  const required = input.side === "sell"
    ? requiredShareAllowance(input.open, input.fund, input.qty, input.nowSec)
    : requiredUsdAllowance(input.open, input.spreadBps, buyerPays(input.qty * input.price, input.spreadBps), input.nowSec);
  return { required, needsApproval: needsApproval(input.allowance, required) };
}
