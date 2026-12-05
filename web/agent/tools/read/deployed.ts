import { explorerAddress } from "@/lib/chain";
import { deployment } from "@/lib/generated/deployment";

export function getDeployedContractsTool(): { name: string; address: string; explorerUrl: string | null }[] {
  return Object.entries(deployment).flatMap(([name, address]) => typeof address === "string" && /^0x[0-9a-fA-F]{40}$/.test(address) ? [{ name, address, explorerUrl: explorerAddress(address) }] : []);
}
