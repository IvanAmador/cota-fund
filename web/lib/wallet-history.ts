import type { FeedEvent } from "./live-feed";

export type WalletEvent = Omit<FeedEvent, "name"> & { name: FeedEvent["name"] | "Frozen" };

export interface HistoryContext { usd: string; symbolOf: (address: string) => string | null; senderOf?: (hash: string) => string | undefined }
export interface HistoryRow {
  hash: `0x${string}`;
  blockNumber: bigint;
  logIndex: number;
  title: string;
  tone: "permitido" | "bloqueado";
  qty?: bigint;
  usd6?: bigint;
}

const ZERO = "0x0000000000000000000000000000000000000000";
type Candidate = Omit<HistoryRow, "hash" | "blockNumber" | "logIndex"> & { priority: number };

/** Uma linha por transação que envolve a carteira; quando há vários eventos, vale o que descreve a ação. */
export function walletHistory(events: readonly WalletEvent[], wallet: string, context: HistoryContext, limit = 10): HistoryRow[] {
  const me = wallet.toLowerCase();
  const is = (value: unknown) => typeof value === "string" && value.toLowerCase() === me;
  const text = (value: unknown) => (typeof value === "string" ? value.toLowerCase() : "");
  const big = (value: unknown) => (typeof value === "bigint" ? value : undefined);
  const symbol = (address: unknown) => context.symbolOf(text(address));
  const withSymbol = (title: string, name: string | null) => (name ? `${title} · ${name}` : title);
  const mine = new Set<string>();
  for (const event of events) if (event.name === "OrderCreated" && is(event.args.maker)) mine.add(String(event.args.id));

  function describe(event: WalletEvent): Candidate | null {
    const { name, args } = event;
    const ok = "permitido" as const;
    const no = "bloqueado" as const;
    switch (name) {
      case "Subscribed":
        return is(args.buyer) ? { priority: 9, tone: ok, title: withSymbol("Subscrição", symbol(event.address)), qty: big(args.qty), usd6: big(args.paid) } : null;
      case "Settled": {
        if (!is(args.buyer) && !is(args.seller)) return null;
        const buying = is(args.buyer);
        return { priority: 8, tone: ok, title: withSymbol(buying ? "Compra no mercado" : "Venda no mercado", symbol(args.fund)), qty: big(args.qty), usd6: big(buying ? args.buyerPays : args.sellerReceives) };
      }
      case "SettlementRefused":
        return (mine.has(String(args.id)) || is(context.senderOf?.(event.hash))) ? { priority: 7, tone: no, title: withSymbol(`Liquidação da oferta #${String(args.id)} recusada`, symbol(args.fund)) } : null;
      case "TransferBlocked":
        return is(args.from) || is(args.to) ? { priority: 7, tone: no, title: withSymbol("Transferência bloqueada", symbol(event.address)), qty: big(args.qty) } : null;
      case "OrderCreated":
        return is(args.maker) ? { priority: 6, tone: ok, title: withSymbol(`Oferta #${String(args.id)} de ${Number(args.side) === 0 ? "venda" : "compra"} criada`, symbol(args.fund)), qty: big(args.qty) } : null;
      case "OrderCancelled":
        return mine.has(String(args.id)) ? { priority: 6, tone: ok, title: withSymbol(`Oferta #${String(args.id)} cancelada`, symbol(args.fund)) } : null;
      case "Transfer": {
        if (!is(args.from) && !is(args.to)) return null;
        const mint = text(args.from) === ZERO;
        const burn = text(args.to) === ZERO;
        if (event.address.toLowerCase() === context.usd.toLowerCase()) {
          const title = mint ? "Depósito de tUSD" : burn ? "Queima de tUSD" : is(args.to) ? "tUSD recebido" : "tUSD enviado";
          return { priority: 3, tone: ok, title, usd6: big(args.value) };
        }
        const title = mint ? "Cotas emitidas" : is(args.to) ? "Cotas recebidas" : "Cotas enviadas";
        return { priority: 4, tone: ok, title: withSymbol(title, symbol(event.address)), qty: big(args.value) };
      }
      case "Approved":
        return is(args.who) ? { priority: 2, tone: ok, title: "Carteira aprovada pelo emissor" } : null;
      case "Revoked":
        return is(args.who) ? { priority: 2, tone: ok, title: "Aprovação revogada pelo emissor" } : null;
      case "Frozen":
        return is(args.who) ? { priority: 2, tone: ok, title: args.frozen ? "Carteira congelada" : "Carteira descongelada" } : null;
      default:
        return null;
    }
  }

  const byHash = new Map<string, HistoryRow & { priority: number }>();
  for (const event of events) {
    const found = describe(event);
    if (!found) continue;
    const key = event.hash.toLowerCase();
    const previous = byHash.get(key);
    if (!previous || found.priority > previous.priority) byHash.set(key, { ...found, hash: event.hash, blockNumber: event.blockNumber, logIndex: event.logIndex });
  }
  return [...byHash.values()]
    .sort((a, b) => (a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber < b.blockNumber ? 1 : -1))
    .slice(0, limit)
    .map(({ priority: _priority, ...row }) => row);
}
