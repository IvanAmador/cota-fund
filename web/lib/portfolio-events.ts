import type { Address } from "viem";
import type { CostEvent } from "@/lib/portfolio-pnl";

type TransferIn = { txHash: string; qty: bigint; block: bigint; logIndex: number };
type TransferOut = Omit<TransferIn, "txHash">;
type Buy = Extract<CostEvent, { kind: "buy" }> & { txHash: string };

export function classifyTransfers({ transfersIn, transfersOut, buys }: {
  address: Address; transfersIn: TransferIn[]; transfersOut: TransferOut[]; buys: Buy[];
}): CostEvent[] {
  const purchased = new Map<string, bigint>();
  for (const buy of buys) {
    const hash = buy.txHash.toLowerCase();
    purchased.set(hash, (purchased.get(hash) ?? 0n) + buy.qty);
  }
  const incoming = new Map<string, TransferIn>();
  for (const transfer of transfersIn) {
    const hash = transfer.txHash.toLowerCase();
    const previous = incoming.get(hash);
    if (!previous) incoming.set(hash, { ...transfer });
    else {
      previous.qty += transfer.qty;
      if (transfer.block < previous.block || (transfer.block === previous.block && transfer.logIndex < previous.logIndex)) {
        previous.block = transfer.block;
        previous.logIndex = transfer.logIndex;
      }
    }
  }
  const result: CostEvent[] = buys.map(({ txHash: _txHash, ...buy }) => buy);
  result.push(...transfersOut.map(({ qty, block, logIndex }): CostEvent => ({ kind: "out", qty, block, logIndex })));
  for (const [hash, transfer] of incoming) {
    const qty = transfer.qty - (purchased.get(hash) ?? 0n);
    if (qty > 0n) result.push({ kind: "in_unpriced", qty, block: transfer.block, logIndex: transfer.logIndex });
  }
  return result;
}
