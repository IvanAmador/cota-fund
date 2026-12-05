import { parseAbiItem, type Address } from "viem";
import type { CostEvent } from "@/lib/portfolio-pnl";

export const subscribedEvent = parseAbiItem("event Subscribed(address indexed buyer,uint256 qty,uint256 navUsd6,uint8 source,uint64 navTs,uint256 paid,uint256 supplyAfter,uint256 attestedMax)");

type SubscribedLog = {
  args: { buyer?: Address; qty?: bigint; paid?: bigint };
  blockNumber: bigint | null;
  logIndex: number | null;
};

export function subscribedToCostEvent(log: SubscribedLog): Extract<CostEvent, { kind: "buy" }> {
  if (log.args.qty === undefined || log.args.paid === undefined || log.blockNumber === null || log.logIndex === null) {
    throw new Error("Evento Subscribed incompleto.");
  }
  return { kind: "buy", qty: log.args.qty, amountUsd6: log.args.paid, block: log.blockNumber, logIndex: log.logIndex };
}
