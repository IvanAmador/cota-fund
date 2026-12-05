import { dataSaoPaulo, usd6ParaBrl6 } from "@/lib/cambio/convert";
import type { TaxaDia } from "@/lib/cambio/types";
import { positionPnl, type CostEvent, type PositionCost, type PositionPnl } from "@/lib/portfolio-pnl";

export function eventosEmBrl(events: readonly CostEvent[], taxas: Record<string, TaxaDia>): CostEvent[] | null {
  const converted: CostEvent[] = [];
  for (const event of events) {
    if (event.kind !== "buy") { converted.push(event); continue; }
    if (!event.timestamp || !Number.isSafeInteger(event.timestamp)) return null;
    const taxa = taxas[dataSaoPaulo(event.timestamp)];
    if (!taxa || !/^\d+$/.test(taxa.taxaE6)) return null;
    converted.push({ ...event, amountUsd6: usd6ParaBrl6(event.amountUsd6, BigInt(taxa.taxaE6)) });
  }
  return converted;
}

export function resultadoBrl(balance: bigint, navUsd6: bigint, taxaAtualE6: bigint, custoBrl: PositionCost): PositionPnl {
  return positionPnl(balance, usd6ParaBrl6(navUsd6, taxaAtualE6), custoBrl);
}

export async function comHorarios(byFund: Record<number, CostEvent[]>, lerBloco: (block: bigint) => Promise<number>, signal?: AbortSignal): Promise<Record<number, CostEvent[]>> {
  const blocks = [...new Set(Object.values(byFund).flatMap(events => events.filter(event => event.kind === "buy" && !event.timestamp).map(event => event.block.toString())))];
  const timestamps = new Map<string, number>();
  let cursor = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Tempo limite excedido.")), 30_000);
    cancel = () => reject(new Error("Leitura cancelada."));
    if (signal?.aborted) cancel(); else signal?.addEventListener("abort", cancel, { once: true });
  });
  const worker = async () => {
    while (!stopped && !signal?.aborted && cursor < blocks.length) {
      const block = blocks[cursor++];
      const timestamp = await lerBloco(BigInt(block));
      if (!Number.isSafeInteger(timestamp) || timestamp <= 0) throw new Error("Horário de bloco inválido.");
      timestamps.set(block, timestamp);
    }
  };
  try { await Promise.race([Promise.all(Array.from({ length: Math.min(4, blocks.length) }, worker)), deadline]); }
  finally { stopped = true; if (timer !== undefined) clearTimeout(timer); if (cancel) signal?.removeEventListener("abort", cancel); }
  return Object.fromEntries(Object.entries(byFund).map(([fund, events]) => [fund, events.map(event => event.kind === "buy" ? { ...event, timestamp: event.timestamp || timestamps.get(event.block.toString()) } : event)]));
}
