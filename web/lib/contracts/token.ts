import { revertData } from "@/lib/revert-data";
import { decodeEventLog, parseAbiItem, type Address, type Hex } from "viem";
import { createWalletClient } from "viem";
import { FundTokenAbi } from "@/lib/generated/abis";
import { personaAccount, type PersonaId } from "@/lib/personas";
import { chain, walletTransport } from "@/lib/chain";
import { decodeTransferRestricted } from "@/lib/decode";
import { fundAddress, fundLockup, fundMax, fundNavAddress, MARKET, publicClient } from "./clients";
import { FundNavAbi, LockupModuleAbi, MaxBalanceModuleAbi, SecondaryMarketAbi } from "@/lib/generated/abis";

export async function walletData(fund: number, who: Address) {
  const token = fundAddress(fund);
  const lock = fundLockup(fund);
  const max = fundMax(fund);
  const client = publicClient();
  const fundNav = fundNavAddress(fund);
  const [balance, totalSupply, limits, lots, released, next, lockSeconds, nav, assets, plUsd6, cashUsd6, physicalCashUsd6, authorizedShares, initialNavUsd6] = await Promise.all([
    client.readContract({ address: token, abi: FundTokenAbi, functionName: "balanceOf", args: [who] }),
    client.readContract({ address: token, abi: FundTokenAbi, functionName: "totalSupply" }),
    client.readContract({ address: max, abi: MaxBalanceModuleAbi, functionName: "maxBps" }),
    client.readContract({ address: lock, abi: LockupModuleAbi, functionName: "lots", args: [who] }),
    client.readContract({ address: lock, abi: LockupModuleAbi, functionName: "releasedBalance", args: [who] }),
    client.readContract({ address: lock, abi: LockupModuleAbi, functionName: "nextReleaseIn", args: [who] }),
    client.readContract({ address: lock, abi: LockupModuleAbi, functionName: "lockupSeconds" }),
    client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "navInfo", args: [token] }),
    client.readContract({ address: fundNav, abi: FundNavAbi, functionName: "assets" }),
    client.readContract({ address: fundNav, abi: FundNavAbi, functionName: "plUsd6" }),
    client.readContract({ address: fundNav, abi: FundNavAbi, functionName: "cashUsd6" }),
    client.readContract({ address: fundNav, abi: FundNavAbi, functionName: "physicalCashUsd6" }),
    client.readContract({ address: fundNav, abi: FundNavAbi, functionName: "authorizedShares" }),
    client.readContract({ address: fundNav, abi: FundNavAbi, functionName: "initialNavUsd6" }),
  ]);
  return {
    balance,
    totalSupply,
    maxBps: Number(limits),
    lots,
    released,
    nextRelease: next,
    lockupSeconds: lockSeconds,
    nav: { usd6: nav[0], timestamp: Number(nav[1]), fresh: nav[2], source: Number(nav[3]) },
    assets,
    plUsd6,
    cashUsd6,
    physicalCashUsd6,
    authorizedShares,
    initialNavUsd6,
  };
}

export async function previewTransfer(fund: number, from: Address, to: Address, qty: bigint) {
  return publicClient().readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "preview", args: [from, to, qty] });
}

export const blockedEvent = parseAbiItem("event TransferBlocked(address indexed from,address indexed to,uint256 qty,uint8 code,uint256 data)");

export async function sendTransfer(fund: number, id: PersonaId, to: Address, qty: bigint, force = false, observe?: (hash: Hex, status: "pending" | "success" | "reverted") => void) {
  const account = personaAccount(id);
  const wallet = createWalletClient({ account, chain, transport: walletTransport() });
  try {
    const hash = await wallet.writeContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: force ? "tryTransfer" : "transfer", args: [to, qty] });
    observe?.(hash, "pending");
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    observe?.(hash, receipt.status === "success" ? "success" : "reverted");
    const blocked = receipt.logs.flatMap((log) => {
      try {
        const event = decodeEventLog({ abi: [blockedEvent], data: log.data, topics: log.topics });
        return event.eventName === "TransferBlocked" ? [event.args] : [];
      } catch {
        return [];
      }
    });
    return { hash, receipt, blocked };
  } catch (error) {
    const data = revertData(error);
    const decoded = data ? decodeTransferRestricted(data) : null;
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), { decoded });
  }
}
