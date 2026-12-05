import { parseAbiItem } from "viem";
import { contractAddress, fundAddress, MARKET, publicClient, REGISTRY, USD } from "./contracts/clients";
import { cachedLogs } from "./contracts/market";
import type { FundOption } from "./funds";
import { walletHistory, type HistoryRow, type WalletEvent } from "./wallet-history";

const events = [
  parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)"),
  parseAbiItem("event TransferBlocked(address indexed from,address indexed to,uint256 qty,uint8 code,uint256 data)"),
  parseAbiItem("event Settled(uint256 indexed id,address indexed fund,address buyer,address seller,uint256 qty,uint256 price,uint256 buyerPays,uint256 sellerReceives,uint256 treasuryAmount,uint8 source,uint64 navTs)"),
  parseAbiItem("event SettlementRefused(uint256 indexed id,address indexed fund,uint8 code,uint256 data)"),
  parseAbiItem("event OrderCreated(uint256 indexed id,address indexed fund,address indexed maker,uint8 side,uint256 qty,uint256 price,uint64 expiresAt)"),
  parseAbiItem("event OrderCancelled(uint256 indexed id,address indexed fund)"),
  parseAbiItem("event Subscribed(address indexed buyer,uint256 qty,uint256 navUsd6,uint8 source,uint64 navTs,uint256 paid,uint256 supplyAfter,uint256 attestedMax)"),
  parseAbiItem("event Approved(address indexed who,uint8 jurisdiction)"),
  parseAbiItem("event Revoked(address indexed who)"),
  parseAbiItem("event Frozen(address indexed who,bool frozen)"),
] as const;

export type WalletHistoryRow = HistoryRow & { timestamp: number };

export async function readWalletHistory(wallet: string, funds: readonly FundOption[], limit = 10): Promise<WalletHistoryRow[]> {
  const client = publicClient();
  const symbols = new Map<string, string>();
  const addresses = [MARKET, REGISTRY, USD];
  for (const fund of funds) {
    const token = fundAddress(fund.index);
    const subscription = contractAddress(`fund${fund.index}_subscription`);
    symbols.set(token.toLowerCase(), fund.symbol);
    symbols.set(subscription.toLowerCase(), fund.symbol);
    addresses.push(token, subscription);
  }
  // Uma consulta só para todos os contratos; o cache incremental é compartilhado entre carteiras.
  const logs = await cachedLogs(`wallet-history:${addresses.join(",").toLowerCase()}`, (fromBlock, toBlock) => client.getLogs({ address: addresses, events, fromBlock, toBlock }));
  const decoded = logs.flatMap((log) => log.eventName && log.blockNumber !== null && log.transactionHash && log.logIndex !== null
    ? [{ name: log.eventName, address: log.address, args: log.args as Record<string, unknown>, blockNumber: log.blockNumber, logIndex: log.logIndex, hash: log.transactionHash } as WalletEvent]
    : []);
  const refusals = decoded.filter((event) => event.name === "SettlementRefused").sort((a, b) => a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber < b.blockNumber ? 1 : -1).slice(0, 20);
  const senders = new Map(await Promise.all(refusals.map(async (event) => [event.hash.toLowerCase(), await client.getTransaction({ hash: event.hash }).then((tx) => tx.from).catch(() => undefined)] as const)));
  const rows = walletHistory(decoded, wallet, { usd: USD, senderOf: (hash) => senders.get(hash.toLowerCase()), symbolOf: (address) => symbols.get(address.toLowerCase()) ?? null }, limit);
  const blocks = [...new Set(rows.map((row) => row.blockNumber))];
  const times = new Map(await Promise.all(blocks.map(async (blockNumber) => [blockNumber, Number((await client.getBlock({ blockNumber })).timestamp)] as const)));
  return rows.map((row) => ({ ...row, timestamp: times.get(row.blockNumber) ?? 0 }));
}
