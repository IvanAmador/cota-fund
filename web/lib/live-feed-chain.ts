import { parseAbiItem } from "viem";
import { publicClient } from "./chain";
import { contractAddress, fundAddress, MARKET, REGISTRY } from "./contracts/clients";
import { loadFundCatalog } from "./fund-catalog-core";
import { FUNDS } from "./funds";
import { deploymentBlock } from "./logs";
import { PERSONAS, personaAddress } from "./personas";
import { shortAddress } from "./evidence";
import type { FeedContext, FeedDeps, FeedEvent } from "./live-feed";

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
  parseAbiItem("event Removed(address indexed who)"),
] as const;

export async function openFeed(): Promise<{ deps: FeedDeps; context: FeedContext; latest: bigint; floor: bigint; partial: boolean }> {
  const client = publicClient(); let partial = false;
  const [funds, latest] = await Promise.all([loadFundCatalog().catch(() => { partial = true; return FUNDS; }), client.getBlockNumber()]);
  const symbols = new Map<string, string>();
  const addresses = [MARKET, REGISTRY];
  for (const fund of funds) {
    const token = fundAddress(fund.index); const subscription = contractAddress(`fund${fund.index}_subscription`);
    symbols.set(token.toLowerCase(), fund.symbol); symbols.set(subscription.toLowerCase(), fund.symbol);
    addresses.push(token, subscription);
  }
  const context: FeedContext = {
    symbolOf: address => symbols.get(address.toLowerCase()) ?? null,
    nameOf: address => PERSONAS.find(persona => personaAddress(persona.id).toLowerCase() === address.toLowerCase())?.completo ?? shortAddress(address),
  };
  const deps: FeedDeps = {
    fetchPage: async (fromBlock, toBlock) => {
      const logs = await client.getLogs({ address: addresses, events, fromBlock, toBlock });
      return logs.flatMap(log => log.eventName && log.blockNumber !== null && log.transactionHash && log.logIndex !== null ? [{ name: log.eventName, address: log.address, args: log.args as Record<string, unknown>, blockNumber: log.blockNumber, logIndex: log.logIndex, hash: log.transactionHash } as FeedEvent] : []);
    },
    blockTime: async blockNumber => Number((await client.getBlock({ blockNumber })).timestamp),
  };
  return { deps, context, latest, floor: deploymentBlock(), partial };
}
