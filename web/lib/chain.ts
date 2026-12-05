import { createPublicClient, defineChain, fallback, http, type PublicClient } from "viem";
import { baseSepolia } from "viem/chains";
import { resilientTransport } from "./rpc-transport";

/** Rede local (anvil) usada nos ensaios; Base Sepolia no deploy final. */
export const anvilLocal = defineChain({
  id: 31337,
  name: "Anvil local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
});

const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);

if (chainId !== anvilLocal.id && chainId !== baseSepolia.id) {
  throw new Error(`NEXT_PUBLIC_CHAIN_ID=${process.env.NEXT_PUBLIC_CHAIN_ID} não é suportado. Use 31337 (Anvil) ou 84532 (Base Sepolia).`);
}

export const chain = chainId === anvilLocal.id ? anvilLocal : baseSepolia;

/** Base do explorador; `NEXT_PUBLIC_EXPLORER_URL` sobrescreve o padrão da rede. Anvil não tem explorador. */
export function explorerBase(): string | null {
  const configured = process.env.NEXT_PUBLIC_EXPLORER_URL?.trim().replace(/\/+$/, "");
  if (configured && /^https?:\/\//.test(configured)) return configured;
  return chain.blockExplorers?.default.url ?? null;
}

/** RPCs separados por virgula; o primeiro e o principal, os demais sao reserva. */
export function rpcUrls(raw: string | undefined = process.env.NEXT_PUBLIC_RPC_URLS): string[] {
  const list = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.length ? list : [...chain.rpcUrls.default.http];
}

export function explorerTx(hash: string): string | null {
  const base = explorerBase();
  return base ? `${base}/tx/${hash}` : null;
}

export function explorerAddress(address: string): string | null {
  const base = explorerBase();
  return base ? `${base}/address/${address}` : null;
}

/** Transporte único para carteiras: mesmos RPCs (com reserva) usados nas leituras. */
export function walletTransport() {
  return chain.id === anvilLocal.id
    ? fallback(rpcUrls().map((url) => http(url, { retryCount: 1, timeout: 15_000 })))
    : resilientTransport(rpcUrls(), 15_000);
}

let client: PublicClient | undefined;

export function publicClient(): PublicClient {
  client ??= createPublicClient({
    chain,
    transport: chain.id === anvilLocal.id
      ? fallback(rpcUrls().map((url) => http(url, { retryCount: 1, timeout: 8_000 })))
      : resilientTransport(rpcUrls(), 8_000),
    ...(chain.id === anvilLocal.id ? {} : { batch: { multicall: true } }),
  }) as PublicClient;
  return client;
}
