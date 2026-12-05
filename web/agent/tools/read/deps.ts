import { decodeErrorResult, erc20Abi, zeroAddress, type Address } from "viem";
import { loadFundCatalog } from "@/lib/fund-catalog-core";
import { previewTransfer, walletData } from "@/lib/contracts/token";
import type { FundOption } from "@/lib/funds";
import { readMarket, readOrdersOf, quoteOrder, acceptanceRequirements, type MarketOrder, type MarketSnapshot } from "@/lib/contracts/market";
import { fundAddress, MARKET, publicClient, USD } from "@/lib/contracts/clients";
import { FundTokenAbi, SecondaryMarketAbi } from "@/lib/generated/abis";
import { isOpenNow } from "@/lib/market-allowance";
import { revertData } from "@/lib/revert-data";

export type PublicMarket = Pick<MarketSnapshot, "orders" | "nav" | "bandBps" | "spreadBps" | "penaltyBps"> & { penaltyAgeSecs: bigint; paused: boolean; scanned: number; asOf: number };

export type JsonSafe<T> = T extends bigint ? string : T extends readonly (infer U)[] ? JsonSafe<U>[] : T extends object ? { [K in keyof T]: JsonSafe<T[K]> } : T;
export type FundPublic = { index: number; symbol: string; name: string; totalSupply: bigint; authorizedShares: bigint; maxBps: number; lockupSeconds: bigint; nav: { usd6: bigint; timestamp: number; fresh: boolean; source: number }; plUsd6: bigint; cashUsd6: bigint };
export type FundOverview = JsonSafe<FundPublic> & { navSource: "Chainlink" | "Fallback assinado" | "Sem fonte" };
export type WalletPosition = JsonSafe<{ fundIndex: number; address: Address; balance: bigint; released: bigint; locked: bigint; nextRelease: bigint }>;
export interface ReadDeps {
  catalog(): Promise<FundOption[]>;
  wallet(fund: number, who: Address): ReturnType<typeof walletData>;
  fundPublic(fund: number): Promise<FundPublic>;
  preview(fund: number, from: Address, to: Address, qty: bigint): ReturnType<typeof previewTransfer>;
  market(fund: number): Promise<PublicMarket>;
  freshMarket(fund: number): Promise<PublicMarket>;
  openOrdersOf(maker: Address): Promise<MarketOrder[]>;
  allowances(fund: number, who: Address): Promise<{ shareAllowance: bigint; usdAllowance: bigint; usdBalance: bigint }>;
  blockTime(): Promise<number>;
  marketPublic(fund: number): Promise<Omit<PublicMarket, "paused">>;
  marketPaused(fund: number): Promise<boolean>;
  order(id: bigint): Promise<MarketOrder | null>;
  quote(id: bigint, taker: Address): ReturnType<typeof quoteOrder>;
  requirements(order: MarketOrder, taker: Address): ReturnType<typeof acceptanceRequirements>;
  shareBalance(fund: number, who: Address): Promise<bigint>;
}

const cache = new Map<number, { expires: number; value: Omit<PublicMarket, "paused"> }>();
const pending = new Map<number, Promise<Omit<PublicMarket, "paused">>>();
const generations = new Map<number, number>();
let catalogCache: { expires: number; value: FundOption[] } | undefined;
async function catalog(): Promise<FundOption[]> {
  if (catalogCache && Date.now() < catalogCache.expires) return catalogCache.value;
  const value = await loadFundCatalog();
  catalogCache = { value, expires: Date.now() + 60_000 };
  return value;
}
async function marketPaused(fund: number): Promise<boolean> {
  const info = await publicClient().readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "fundInfo", args: [fundAddress(fund)] });
  return info.paused;
}
async function publicMarket(fund: number, fresh = false): Promise<Omit<PublicMarket, "paused">> {
  if (fresh) { cache.delete(fund); pending.delete(fund); generations.set(fund, (generations.get(fund) ?? 0) + 1); }
  const hit = cache.get(fund);
  if (hit && Date.now() < hit.expires) { cache.delete(fund); cache.set(fund, hit); return hit.value; }
  const existing = pending.get(fund);
  if (existing) return existing;
  const generation = generations.get(fund) ?? 0;
  const request = (async () => {
    const [snapshot, penaltyAgeSecs] = await Promise.all([readMarket(fund, zeroAddress), publicClient().readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "penaltyAgeSecs" })]);
    const { orders, nav, bandBps, spreadBps, penaltyBps } = snapshot;
    const value = { orders, nav, bandBps, spreadBps, penaltyBps, penaltyAgeSecs, scanned: orders.length, asOf: Date.now() };
    if ((generations.get(fund) ?? 0) === generation) {
      cache.delete(fund); cache.set(fund, { value, expires: Date.now() + 15000 });
      while (cache.size > 8) cache.delete(cache.keys().next().value!);
    }
    return value;
  })();
  pending.set(fund, request);
  try { return await request; } finally { if (pending.get(fund) === request) pending.delete(fund); }
}

export const realReadDeps: ReadDeps = {
  catalog,
  wallet: walletData,
  preview: previewTransfer,
  quote: quoteOrder,
  requirements: acceptanceRequirements,
  marketPublic: publicMarket,
  marketPaused,
  async market(fund) {
    const [value, paused] = await Promise.all([publicMarket(fund), marketPaused(fund)]);
    return { ...value, paused };
  },
  async freshMarket(fund) {
    const [value, paused] = await Promise.all([publicMarket(fund, true), marketPaused(fund)]);
    return { ...value, paused };
  },
  async blockTime() {
    return Number((await publicClient().getBlock({ blockTag: "latest" })).timestamp);
  },
  async openOrdersOf(maker) {
    const [orders, now] = await Promise.all([readOrdersOf(maker), realReadDeps.blockTime()]);
    return orders.filter((order) => isOpenNow(order, now));
  },
  async allowances(fund, who) {
    const client = publicClient();
    const [shareAllowance, usdAllowance, usdBalance] = await Promise.all([
      client.readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "allowance", args: [who, MARKET] }),
      client.readContract({ address: USD, abi: erc20Abi, functionName: "allowance", args: [who, MARKET] }),
      client.readContract({ address: USD, abi: erc20Abi, functionName: "balanceOf", args: [who] }),
    ]);
    return { shareAllowance, usdAllowance, usdBalance };
  },
  async order(id) {
    try {
      const client = publicClient();
      const [order, status] = await Promise.all([client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "getOrder", args: [id] }), client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "status", args: [id] })]);
      return { ...order, id, side: Number(order.side), status: Number(status), refusal: null, proofHash: null };
    } catch (error) {
      const data = revertData(error);
      if (data) { try { if (decodeErrorResult({ abi: SecondaryMarketAbi, data }).errorName === "UnknownOrder") return null; } catch { /* propagate the RPC failure */ } }
      throw error;
    }
  },
  async shareBalance(fund, who) {
    return publicClient().readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "balanceOf", args: [who] });
  },
  async fundPublic(index) {
    const fund = (await loadFundCatalog()).find((item) => item.index === index);
    if (!fund) throw new Error("Fundo inexistente.");
    const { totalSupply, authorizedShares, maxBps, lockupSeconds, nav, plUsd6, cashUsd6 } = await walletData(index, zeroAddress);
    return { ...fund, totalSupply, authorizedShares, maxBps, lockupSeconds, nav, plUsd6, cashUsd6 };
  },
};
