import { collectLogs, deploymentBlock } from "@/lib/logs";
import { parseAbi, parseAbiItem, type Address } from "viem";
import { publicClient } from "@/lib/chain";
import { contractAddress } from "@/lib/contracts/clients";
import { FundFactoryAbi } from "@/lib/contracts/f5-abi";

const ChainlinkFeedAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
]);

const SignedNavOracleAbi = parseAbi([
  "function navPerShare() view returns (uint256 usd6, uint64 ts, bool fresh)",
  "function lastNonce() view returns (uint64)",
  "function signer() view returns (address)",
]);
const NavUpdated = parseAbiItem("event NavUpdated(uint256 navUsd6,uint64 ts,uint64 validUntil,uint64 nonce)");
const FundCreated = parseAbiItem("event FundCreated(uint256 indexed index,address indexed token,string name)");
const FeedSet = parseAbiItem("event FeedSet(address indexed feed,uint8 decimals,uint64 maxAge)");

export interface ChainlinkRoundRead {
  feed: Address;
  roundId: bigint;
  answer: bigint;
  updatedAt: bigint;
  decimals: number;
}

export async function readChainlinkRound(feed: Address): Promise<ChainlinkRoundRead> {
  const client = publicClient();
  const [round, decimals] = await Promise.all([
    client.readContract({ address: feed, abi: ChainlinkFeedAbi, functionName: "latestRoundData" }),
    client.readContract({ address: feed, abi: ChainlinkFeedAbi, functionName: "decimals" }),
  ]);
  return { feed, roundId: round[0], answer: round[1], updatedAt: round[3], decimals: Number(decimals) };
}

export async function readSignedNavReport(oracle: Address) {
  const client = publicClient();
  const [nav, nonce, signer, reports] = await Promise.all([
    client.readContract({ address: oracle, abi: SignedNavOracleAbi, functionName: "navPerShare" }),
    client.readContract({ address: oracle, abi: SignedNavOracleAbi, functionName: "lastNonce" }),
    client.readContract({ address: oracle, abi: SignedNavOracleAbi, functionName: "signer" }),
    collectLogs((fromBlock, toBlock) => client.getLogs({ address: oracle, event: NavUpdated, fromBlock, toBlock })),
  ]);
  const latest = reports.at(-1);
  return {
    valueUsd6: nav[0],
    timestamp: nav[1],
    fresh: nav[2],
    validUntil: latest?.args.validUntil ?? 0n,
    nonce,
    signer,
  };
}

export async function readFundFeedMaxAge(fundIndex: number, feed: Address): Promise<bigint> {
  const client = publicClient();
  const factory = contractAddress("factory");
  const [createdEvents, currentConfig] = await Promise.all([
    collectLogs((fromBlock, toBlock) => client.getLogs({ address: factory, event: FundCreated, args: { index: BigInt(fundIndex) }, fromBlock, toBlock })),
    client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "feedInfo", args: [feed] }),
  ]);
  const createdEvent = createdEvents.at(-1);
  const createdAt = createdEvent?.blockNumber;
  if (createdAt === undefined || !createdEvent) return currentConfig[2];
  const feedEvents = await collectLogs((fromBlock, toBlock) => client.getLogs({ address: factory, event: FeedSet, args: { feed }, fromBlock, toBlock }), deploymentBlock(), createdAt);
  const relevantEvents = feedEvents.filter((event) =>
    event.blockNumber < createdAt
      || (event.blockNumber === createdAt && (event.logIndex ?? 0) <= (createdEvent.logIndex ?? 0)),
  );
  return relevantEvents.at(-1)?.args.maxAge ?? currentConfig[2];
}
