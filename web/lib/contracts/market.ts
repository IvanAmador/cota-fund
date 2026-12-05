import { renewSimulatedFeedsIfStale } from "@/lib/auto-renew";
import { revertData } from "@/lib/revert-data";
import { createWalletClient, decodeErrorResult, decodeEventLog, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { FundTokenAbi, LockupModuleAbi, SecondaryMarketAbi } from "@/lib/generated/abis";
import { personaAccount, type PersonaId } from "@/lib/personas";
import { collectLogs, deploymentBlock } from "@/lib/logs";
import { chain, walletTransport } from "@/lib/chain";
import { decodeTransferRestricted } from "@/lib/decode";
import { fundAddress, MARKET, publicClient, USD } from "./clients";

const OrderCreatedEvent = parseAbiItem("event OrderCreated(uint256 indexed id,address indexed fund,address indexed maker,uint8 side,uint256 qty,uint256 price,uint64 expiresAt)");
const SettlementRefusedEvent = parseAbiItem("event SettlementRefused(uint256 indexed id,address indexed fund,uint8 code,uint256 data)");
const SettledEvent = parseAbiItem("event Settled(uint256 indexed id,address indexed fund,address buyer,address seller,uint256 qty,uint256 price,uint256 buyerPays,uint256 sellerReceives,uint256 treasuryAmount,uint8 source,uint64 navTs)");
const OrderCancelledEvent = parseAbiItem("event OrderCancelled(uint256 indexed id,address indexed fund)");
const MockUSDAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner,address spender) view returns (uint256)",
  "function approve(address spender,uint256 value) returns (bool)",
  "function faucet()",
]);

type CachedLog = { blockNumber: bigint | null; transactionHash: string | null; logIndex: number | null };
type LogCacheEntry = { logs: CachedLog[]; scannedTo: bigint };
const logCache = new Map<string, LogCacheEntry>();
const logScans = new Map<string, Promise<CachedLog[]>>();

export async function cachedLogs<T extends CachedLog>(key: string, fetcher: (fromBlock: bigint, toBlock: bigint | "latest") => Promise<T[]>): Promise<T[]> {
  const pending = logScans.get(key);
  if (pending) return [...await pending] as T[];
  const scan = (async () => {
    const previous = logCache.get(key);
    const start = deploymentBlock();
    const from = previous && previous.scannedTo > start + 20n ? previous.scannedTo - 20n : start;
    const scannedTo = await publicClient().getBlockNumber();
    const fetched = await collectLogs(fetcher, from);
    const merged = new Map<string, CachedLog>();
    for (const log of [...(previous?.logs.filter((item) => item.blockNumber !== null && item.blockNumber < from) ?? []), ...fetched]) {
      merged.set(`${log.transactionHash}:${log.logIndex}`, log);
    }
    const logs = [...merged.values()].sort((a, b) => {
      const blockA = a.blockNumber ?? 0n, blockB = b.blockNumber ?? 0n;
      return blockA < blockB ? -1 : blockA > blockB ? 1 : (a.logIndex ?? 0) - (b.logIndex ?? 0);
    });
    logCache.set(key, { logs, scannedTo });
    return logs;
  })();
  logScans.set(key, scan);
  try {
    return [...await scan] as T[];
  } finally {
    logScans.delete(key);
  }
}

export interface MarketOrder {
  id: bigint;
  fund: Address;
  maker: Address;
  side: number;
  qty: bigint;
  price: bigint;
  expiresAt: bigint;
  status: number;
  refusal: { code: number; data: bigint } | null;
  proofHash: Hex | null;
  proofKind?: "refusal" | "proof";
  /** Valores gravados no evento Settled, para ofertas liquidadas. */
  settlement?: { buyerPays: bigint; sellerReceives: bigint; treasuryAmount: bigint };
}

export interface MarketSnapshot {
  orders: MarketOrder[];
  nav: { usd6: bigint; timestamp: number; fresh: boolean; source: number };
  bandBps: bigint;
  spreadBps: number;
  penaltyBps: number;
  usdBalance: bigint;
  usdAllowance: bigint;
  shareBalance: bigint;
  shareAllowance: bigint;
}

export async function readOrdersOf(maker: Address): Promise<MarketOrder[]> {
  const client = publicClient();
  const created = await collectLogs((fromBlock, toBlock) => client.getLogs({ address: MARKET, event: OrderCreatedEvent, args: { maker }, fromBlock, toBlock }), deploymentBlock());
  if (created.length > 1000) throw new Error("Não foi possível verificar as ofertas: limite de eventos excedido.");
  return Promise.all(created.map(async (log): Promise<MarketOrder> => {
    const id = log.args.id;
    if (id === undefined) throw new Error("Evento OrderCreated incompleto.");
    const [order, status] = await Promise.all([
      client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "getOrder", args: [id] }),
      client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "status", args: [id] }),
    ]);
    return { ...order, id, side: Number(order.side), status: Number(status), refusal: null, proofHash: null };
  }));
}

export async function readMarket(fundIndex: number, taker: Address): Promise<MarketSnapshot> {
  const client = publicClient();
  const fund = fundAddress(fundIndex);
  const key = `${MARKET.toLowerCase()}:${fund.toLowerCase()}`;
  const [created, refused, settled, cancelled, navRead, bandBps, spreadBps, penaltyBps, usdBalance, usdAllowance, shareBalance, shareAllowance] = await Promise.all([
    cachedLogs(`${key}:OrderCreated`, (fromBlock, toBlock) => client.getLogs({ address: MARKET, event: OrderCreatedEvent, args: { fund }, fromBlock, toBlock })),
    cachedLogs(`${key}:SettlementRefused`, (fromBlock, toBlock) => client.getLogs({ address: MARKET, event: SettlementRefusedEvent, args: { fund }, fromBlock, toBlock })),
    cachedLogs(`${key}:Settled`, (fromBlock, toBlock) => client.getLogs({ address: MARKET, event: SettledEvent, args: { fund }, fromBlock, toBlock })),
    cachedLogs(`${key}:OrderCancelled`, (fromBlock, toBlock) => client.getLogs({ address: MARKET, event: OrderCancelledEvent, args: { fund }, fromBlock, toBlock })),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "navInfo", args: [fund] }),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "bandBps" }),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "spreadBps" }),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "penaltyBps" }),
    client.readContract({ address: USD, abi: MockUSDAbi, functionName: "balanceOf", args: [taker] }),
    client.readContract({ address: USD, abi: MockUSDAbi, functionName: "allowance", args: [taker, MARKET] }),
    client.readContract({ address: fund, abi: FundTokenAbi, functionName: "balanceOf", args: [taker] }),
    client.readContract({ address: fund, abi: FundTokenAbi, functionName: "allowance", args: [taker, MARKET] }),
  ]);

  const recent = created
    .sort((a, b) => Number(BigInt(b.blockNumber ?? 0) - BigInt(a.blockNumber ?? 0)) || Number(BigInt(b.logIndex ?? 0) - BigInt(a.logIndex ?? 0)))
    .slice(0, 50);
  const refusedById = new Map<bigint, { code: number; data: bigint; hash?: Hex }>();
  for (const log of refused) {
    const args = log.args;
    if (args.id !== undefined && args.code !== undefined && args.data !== undefined) {
      refusedById.set(args.id, { code: Number(args.code), data: args.data, hash: log.transactionHash ?? undefined });
    }
  }
  const proofById = new Map<bigint, Hex>();
  for (const log of [...settled, ...cancelled]) {
    if (log.args.id !== undefined && log.transactionHash) proofById.set(log.args.id, log.transactionHash);
  }
  const settlementById = new Map<bigint, NonNullable<MarketOrder["settlement"]>>();
  for (const log of settled) {
    const { id, buyerPays, sellerReceives, treasuryAmount } = log.args;
    if (id !== undefined && buyerPays !== undefined && sellerReceives !== undefined && treasuryAmount !== undefined) settlementById.set(id, { buyerPays, sellerReceives, treasuryAmount });
  }
  const refusalProofIds = new Set<bigint>();
  for (const [id, refusal] of refusedById) {
    if (refusal.hash && !proofById.has(id)) {
      proofById.set(id, refusal.hash);
      refusalProofIds.add(id);
    }
  }

  const orders = await Promise.all(recent.map(async (log): Promise<MarketOrder> => {
    const args = log.args;
    if (args.id === undefined || args.maker === undefined || args.side === undefined || args.qty === undefined || args.price === undefined || args.expiresAt === undefined) {
      throw new Error("Evento OrderCreated incompleto.");
    }
    const [order, status] = await Promise.all([
      client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "getOrder", args: [args.id] }),
      client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "status", args: [args.id] }),
    ]);
    const refusal = refusedById.get(args.id);
    return {
      id: args.id,
      fund,
      maker: order.maker,
      side: Number(order.side),
      qty: order.qty,
      price: order.price,
      expiresAt: order.expiresAt,
      status: Number(status),
      refusal: refusal ? { code: refusal.code, data: refusal.data } : null,
      proofHash: proofById.get(args.id) ?? null,
      proofKind: refusalProofIds.has(args.id) ? "refusal" : "proof",
      settlement: settlementById.get(args.id),
    };
  }));

  return {
    orders,
    nav: { usd6: navRead[0], timestamp: Number(navRead[1]), fresh: navRead[2], source: Number(navRead[3]) },
    bandBps,
    spreadBps: Number(spreadBps),
    penaltyBps: Number(penaltyBps),
    usdBalance,
    usdAllowance,
    shareBalance,
    shareAllowance,
  };
}

export async function readPenaltyContext(order: MarketOrder, taker: Address): Promise<{ penaltyBps: number; penaltyAgeSecs: bigint; youngQty: bigint }> {
  const client = publicClient();
  const [info, penaltyBps, penaltyAgeSecs] = await Promise.all([
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "fundInfo", args: [order.fund] }),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "penaltyBps" }),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "penaltyAgeSecs" }),
  ]);
  const seller = order.side === 0 ? order.maker : taker;
  const youngQty = await client.readContract({ address: info.lockup, abi: LockupModuleAbi, functionName: "youngQty", args: [seller, order.qty, penaltyAgeSecs] });
  return { penaltyBps: Number(penaltyBps), penaltyAgeSecs, youngQty };
}

export async function quoteOrder(id: bigint, taker: Address) {
  return publicClient().readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "quote", args: [id, taker] });
}

export async function acceptanceRequirements(order: MarketOrder, taker: Address) {
  const client = publicClient();
  const seller = order.side === 0 ? order.maker : taker;
  const buyer = order.side === 0 ? taker : order.maker;
  const fund = fundAddressForOrder(order);
  const [shareAllowance, buyerBalance, buyerAllowance] = await Promise.all([
    client.readContract({ address: fund, abi: FundTokenAbi, functionName: "allowance", args: [seller, MARKET] }),
    client.readContract({ address: USD, abi: MockUSDAbi, functionName: "balanceOf", args: [buyer] }),
    client.readContract({ address: USD, abi: MockUSDAbi, functionName: "allowance", args: [buyer, MARKET] }),
  ]);
  return { seller, buyer, shareAllowance, buyerBalance, buyerAllowance };
}

function fundAddressForOrder(order: MarketOrder): Address {
  return order.fund;
}

export type MarketAction = "createSell" | "createBuy" | "cancel" | "accept" | "usdApprove" | "fundApprove" | "faucet";
type MarketValues = { id?: bigint; qty?: bigint; price?: bigint; expiresAt?: bigint; maxBuyerPays?: bigint; minSellerReceives?: bigint; amount?: bigint };

function marketActionRequest(fundIndex: number, action: MarketAction, values: MarketValues) {
  const fund = fundAddress(fundIndex);
  if (action === "createSell" || action === "createBuy") return { kind: "create" as const, request: { address: MARKET, abi: SecondaryMarketAbi, functionName: action, args: [fund, values.qty!, values.price!, values.expiresAt!] as const } };
  if (action === "cancel") return { kind: "cancel" as const, request: { address: MARKET, abi: SecondaryMarketAbi, functionName: "cancel" as const, args: [values.id!] as const } };
  if (action === "accept") return { kind: "accept" as const, request: { address: MARKET, abi: SecondaryMarketAbi, functionName: "acceptWithLimits" as const, args: [values.id!, values.maxBuyerPays!, values.minSellerReceives!] as const } };
  if (action === "usdApprove") return { kind: "usdApprove" as const, request: { address: USD, abi: MockUSDAbi, functionName: "approve" as const, args: [MARKET, values.amount!] as const } };
  if (action === "fundApprove") return { kind: "fundApprove" as const, request: { address: fund, abi: FundTokenAbi, functionName: "approve" as const, args: [MARKET, values.amount!] as const } };
  return { kind: "faucet" as const, request: { address: USD, abi: MockUSDAbi, functionName: "faucet" as const } };
}

export async function simulateMarketAction(fundIndex: number, action: MarketAction, values: MarketValues, account: Address): Promise<void> {
  const call = marketActionRequest(fundIndex, action, values);
  const client = publicClient();
  switch (call.kind) {
    case "create": await client.simulateContract({ ...call.request, account }); break;
    case "cancel": await client.simulateContract({ ...call.request, account }); break;
    case "accept": await client.simulateContract({ ...call.request, account }); break;
    case "usdApprove": { const result = await client.simulateContract({ ...call.request, account }); if (!result.result) throw new Error(); break; }
    case "fundApprove": { const result = await client.simulateContract({ ...call.request, account }); if (!result.result) throw new Error(); break; }
    case "faucet": await client.simulateContract({ ...call.request, account }); break;
  }
}

export async function sendMarketAction(
  fundIndex: number,
  persona: PersonaId,
  action: MarketAction,
  values: MarketValues = {},
  observe?: (hash: Hex, status: "pending" | "success" | "reverted", label?: string) => void,
) {
  const account = personaAccount(persona);
  const wallet = createWalletClient({ account, chain, transport: walletTransport() });
  if (action !== "faucet" && action !== "usdApprove" && action !== "fundApprove" && action !== "cancel") await renewSimulatedFeedsIfStale((label, hash) => observe?.(hash, "success", label));
  try {
    let hash: Hex;
    const call = marketActionRequest(fundIndex, action, values);
    switch (call.kind) {
      case "create": hash = await wallet.writeContract(call.request); break;
      case "cancel": hash = await wallet.writeContract(call.request); break;
      case "accept": hash = await wallet.writeContract(call.request); break;
      case "usdApprove": hash = await wallet.writeContract(call.request); break;
      case "fundApprove": hash = await wallet.writeContract(call.request); break;
      case "faucet": hash = await wallet.writeContract(call.request); break;
    }
    observe?.(hash, "pending");
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    observe?.(hash, receipt.status === "success" ? "success" : "reverted");
    if (receipt.status !== "success") throw new Error("A transação foi revertida on-chain.");
    const refused = receipt.logs.flatMap((log) => {
      try {
        const event = decodeEventLog({ abi: [SettlementRefusedEvent], data: log.data, topics: log.topics });
        return event.eventName === "SettlementRefused" ? [event.args] : [];
      } catch {
        return [];
      }
    });
    return { hash, receipt, refused };
  } catch (error) {
    const data = revertData(error);
    const decoded = data ? decodeTransferRestricted(data) : null;
    let customError: string | undefined;
    if (data && !decoded) {
      try {
        customError = decodeErrorResult({ abi: SecondaryMarketAbi, data }).errorName;
      } catch {
        customError = undefined;
      }
    }
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { decoded, customError });
  }
}
