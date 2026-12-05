import { getAddress, type Address, type Hex } from "viem";
import { chain, explorerAddress, explorerTx, publicClient } from "@/lib/chain";
import { deployment, deploymentChainId } from "@/lib/generated/deployment";

if (deploymentChainId !== chain.id) {
  throw new Error(`Os contratos sincronizados são da rede ${deploymentChainId}, mas NEXT_PUBLIC_CHAIN_ID=${chain.id}. Rode npm run sync com a rede certa.`);
}

const contracts = deployment as Record<string, unknown>;
const liveFundContracts = new Map<number, Record<string, Address>>();

export function rememberFundContracts(index: number, values: Record<string, Address>): void {
  liveFundContracts.set(index, values);
}

export function contractAddress(name: string): Address {
  const value = contracts[name];
  if (typeof value !== "string") {
    const match = /^fund(\d+)_(token|compliance|jurisdiction|lockup|maxBalance|fundNav|fallbackOracle|router|attestation|subscription)$/.exec(name);
    if (match) {
      const dynamic = liveFundContracts.get(Number(match[1]))?.[match[2]];
      if (dynamic) return dynamic;
    }
    throw new Error(`Endereço ausente no deploy: ${name}`);
  }
  return getAddress(value);
}

export const REGISTRY = contractAddress("registry");
export const MARKET = contractAddress("market");
export const USD = contractAddress("usd");

export function fundAddress(index: number): Address {
  return contractAddress(`fund${index}_token`);
}

export function fundLockup(index: number): Address {
  return contractAddress(`fund${index}_lockup`);
}

export function fundMax(index: number): Address {
  return contractAddress(`fund${index}_maxBalance`);
}

export function fundNavAddress(index: number): Address {
  return contractAddress(`fund${index}_fundNav`);
}

export function explorerLink(hash: Hex): string | null {
  return explorerTx(hash);
}

export function explorerAddressLink(address: Address): string | null {
  return explorerAddress(address);
}

export { publicClient };
