import { decodeEventLog, type Hex } from "viem";
import { SecondaryMarketAbi } from "@/lib/generated/abis";

/** Fundo do passo guiado do mercado: o primeiro em que a vendedora tem cota liberada e o NAV está fresco. */
export function pickGuidedFund(candidates: readonly { index: number; released: bigint; navFresh: boolean }[]): number | undefined {
  return candidates.find((item) => item.navFresh && item.released >= 1n)?.index;
}

/** Número da oferta criada, lido do evento OrderCreated no recibo. */
export function createdOrderId(logs: readonly { data: Hex; topics: [Hex, ...Hex[]] | [] }[]): string | undefined {
  for (const log of logs) {
    try {
      const event = decodeEventLog({ abi: SecondaryMarketAbi, data: log.data, topics: log.topics });
      if (event.eventName === "OrderCreated") return event.args.id.toString();
    } catch { /* log de outro contrato */ }
  }
  return undefined;
}
