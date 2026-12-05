import { operatorFetch } from "@/lib/operator-fetch";
import { chain } from "@/lib/chain";
import { contractAddress, publicClient } from "@/lib/contracts/clients";
import { FundFactoryAbi, FundNavReadAbi } from "@/lib/contracts/f5-abi";

/**
 * No Anvil os feeds Chainlink são simulados e envelhecem (maxAge de 30 min). Antes de uma transação
 * que depende do NAV primário, renova feeds e fallback pela rota de servidor se algum fundo estiver
 * sem preço fresco. Em outras redes não faz nada: feeds reais não podem ser republicados por nós.
 * Devolve true quando renovou.
 */
export async function renewSimulatedFeedsIfStale(onTx?: (label: string, hash: `0x${string}`) => void): Promise<boolean> {
  if (chain.id !== 31337 || typeof window === "undefined") return false;
  try {
    const client = publicClient();
    const count = await client.readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "fundCount" });
    const fresh = await Promise.all(Array.from({ length: Number(count) }, async (_, index) => {
      const modules = await client.readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "fundAt", args: [BigInt(index)] });
      const nav = await client.readContract({ address: modules.fundNav, abi: FundNavReadAbi, functionName: "navWithSource" });
      return nav[2];
    }));
    if (fresh.every(Boolean)) return false;
    const response = await operatorFetch("/api/oracle", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "renewFallback" }),
    });
    const body = await response.json().catch(() => ({}));
    reportOracleTxs(body, onTx);
    return response.ok;
  } catch {
    return false;
  }
}

/** Entrega à tela cada hash devolvido por /api/oracle (fallback e feeds simulados). */
export function reportOracleTxs(body: unknown, onTx?: (label: string, hash: `0x${string}`) => void): void {
  if (!onTx || !body || typeof body !== "object") return;
  const { hashes, feedHashes } = body as { hashes?: unknown; feedHashes?: unknown };
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((hash): hash is `0x${string}` => typeof hash === "string" && /^0x[0-9a-fA-F]{64}$/.test(hash)) : []);
  list(hashes).forEach((hash, index) => onTx(`Renovar NAV fallback do fundo (${index + 1})`, hash));
  list(feedHashes).forEach((hash, index) => onTx(`Renovar feed simulado (${index + 1})`, hash));
}
