"use client";

import { useCallback, useEffect, useState } from "react";
import { parseAbiItem, type Address } from "viem";
import { contractAddress, fundAddress, MARKET, publicClient } from "@/lib/contracts/clients";
import { subscribedEvent, subscribedToCostEvent } from "@/lib/contracts/subscription-events";
import type { FundOption } from "@/lib/funds";
import { collectLogs, deploymentBlock } from "@/lib/logs";
import { classifyTransfers } from "@/lib/portfolio-events";
import type { CostEvent } from "@/lib/portfolio-pnl";

const transferEvent = parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)");
const settledEvent = parseAbiItem("event Settled(uint256 indexed id,address indexed fund,address buyer,address seller,uint256 qty,uint256 price,uint256 buyerPays,uint256 sellerReceives,uint256 treasuryAmount,uint8 source,uint64 navTs)");
type State = { status: "idle" | "loading" | "ready" | "error"; byFund: Record<number, CostEvent[]>; toBlock: bigint | null; failedFunds: number[] };
const initial: State = { status: "idle", byFund: {}, toBlock: null, failedFunds: [] };

async function readFund(index: number, address: Address, end: bigint, signal: AbortSignal): Promise<CostEvent[]> {
  const client = publicClient();
  const fund = fundAddress(index);
  const subscription = contractAddress(`fund${index}_subscription`);
  const start = deploymentBlock();
  const check = () => { if (signal.aborted) throw new Error("Leitura cancelada."); };
  const [subscriptions, settlements, incoming, outgoing] = await Promise.all([
    collectLogs((fromBlock, toBlock) => { check(); return client.getLogs({ address: subscription, event: subscribedEvent, args: { buyer: address }, fromBlock, toBlock }); }, start, end),
    collectLogs((fromBlock, toBlock) => { check(); return client.getLogs({ address: MARKET, event: settledEvent, args: { fund }, fromBlock, toBlock }); }, start, end),
    collectLogs((fromBlock, toBlock) => { check(); return client.getLogs({ address: fund, event: transferEvent, args: { to: address }, fromBlock, toBlock }); }, start, end),
    collectLogs((fromBlock, toBlock) => { check(); return client.getLogs({ address: fund, event: transferEvent, args: { from: address }, fromBlock, toBlock }); }, start, end),
  ]);
  check();
  const position = (log: { blockNumber: bigint | null; logIndex: number | null; transactionHash: string | null }) => {
    if (log.blockNumber === null || log.logIndex === null || log.transactionHash === null) throw new Error("Evento incompleto.");
    return { block: log.blockNumber, logIndex: log.logIndex, txHash: log.transactionHash };
  };
  const buys = [
    ...subscriptions.map((log) => ({ ...subscribedToCostEvent(log), txHash: position(log).txHash })),
    ...settlements.filter((log) => log.args.buyer?.toLowerCase() === address.toLowerCase()).map((log) => {
      if (log.args.qty === undefined || log.args.buyerPays === undefined) throw new Error("Evento Settled incompleto.");
      return { kind: "buy" as const, qty: log.args.qty, amountUsd6: log.args.buyerPays, ...position(log) };
    }),
  ];
  return classifyTransfers({ address, buys,
    transfersIn: incoming.map((log) => { if (log.args.value === undefined) throw new Error("Evento Transfer incompleto."); return { qty: log.args.value, ...position(log) }; }),
    transfersOut: outgoing.map((log) => { if (log.args.value === undefined) throw new Error("Evento Transfer incompleto."); return { qty: log.args.value, ...position(log) }; }),
  });
}

export function usePortfolioCost(address: Address | undefined, funds: readonly FundOption[]): State & { retry(): void } {
  const [state, setState] = useState<State>(initial);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  // A mudança de referência do catálogo sem mudança de índices não reinicia a leitura.
  const indices = funds.map((fund) => fund.index).join(",");
  useEffect(() => {
    if (!address) { setState(initial); return; }
    const controller = new AbortController();
    const fundIndices = indices ? indices.split(",").map(Number) : [];
    setState({ status: "loading", byFund: {}, toBlock: null, failedFunds: [] });
    void (async () => {
      try {
        const end = await publicClient().getBlockNumber();
        if (controller.signal.aborted) return;
        const byFund: Record<number, CostEvent[]> = {};
        const failedFunds: number[] = [];
        let cursor = 0;
        const worker = async () => {
          while (!controller.signal.aborted && cursor < fundIndices.length) {
            const index = fundIndices[cursor++];
            const fundController = new AbortController();
            const cancel = () => fundController.abort();
            controller.signal.addEventListener("abort", cancel, { once: true });
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { fundController.abort(); reject(new Error("Tempo limite excedido.")); }, 30_000); });
              byFund[index] = await Promise.race([readFund(index, address, end, fundController.signal), timeout]);
            } catch { if (!controller.signal.aborted) failedFunds.push(index); }
            finally { if (timer !== undefined) clearTimeout(timer); controller.signal.removeEventListener("abort", cancel); }
          }
        };
        await Promise.all(Array.from({ length: Math.min(2, fundIndices.length) }, worker));
        if (!controller.signal.aborted) setState({ status: fundIndices.length > 0 && failedFunds.length === fundIndices.length ? "error" : "ready", byFund, toBlock: end, failedFunds });
      } catch {
        if (!controller.signal.aborted) setState({ status: "error", byFund: {}, toBlock: null, failedFunds: fundIndices });
      }
    })();
    return () => controller.abort();
  }, [address, indices, attempt]);
  return { ...state, retry };
}
