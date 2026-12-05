import { createWalletClient, type Address, type Hex } from "viem";
import { personaAccount, type PersonaId } from "@/lib/personas";
import { chain, walletTransport } from "@/lib/chain";
import { contractAddress, publicClient } from "@/lib/contracts/clients";
import { MockUSDAbi } from "@/lib/contracts/f5-abi";

const WINDOW_SECONDS = 3_600n;

/** Cooldown for an address, or a pure calculation from faucet state in tests. */
export function faucetCooldown(who: Address): Promise<number>;
export function faucetCooldown(windowStart: bigint, minted: bigint, now: bigint): number;
export function faucetCooldown(whoOrStart: Address | bigint, minted?: bigint, now?: bigint): Promise<number> | number {
  if (typeof whoOrStart === "string") {
    const client = publicClient();
    const address = contractAddress("usd");
    return Promise.all([
      client.readContract({ address, abi: MockUSDAbi, functionName: "faucetWindowStart", args: [whoOrStart] }),
      client.readContract({ address, abi: MockUSDAbi, functionName: "faucetMinted", args: [whoOrStart] }),
      client.getBlock(),
    ]).then(([windowStart, amountMinted, block]) => faucetCooldown(windowStart, amountMinted, block.timestamp));
  }
  const windowStart = whoOrStart;
  if (minted === undefined || now === undefined) throw new Error("Estado incompleto do faucet.");
  if (windowStart === 0n || minted === 0n) return 0;
  const availableAfter = windowStart + WINDOW_SECONDS;
  return Number(availableAfter > now ? availableAfter - now : 0n);
}

/**
 * Interpreta valor digitado em pt-BR ("1.000", "1.000,50", "1000,5") ou "1000.5".
 * Ponto unico com 1 a 6 casas e sem virgula e decimal; caso contrario, ponto e milhar.
 * Retorna unidades de 6 casas, ou null se invalido ou nao positivo.
 */
export function parseUsdInput(text: string): bigint | null {
  const t = text.trim();
  if (!t) return null;
  let normalized: string;
  if (t.includes(",")) {
    if (t.indexOf(",") !== t.lastIndexOf(",")) return null;
    const [int, frac] = t.split(",");
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(int)) return null;
    normalized = `${int.replace(/\./g, "")}.${frac}`;
  } else if (/^\d+\.\d{1,6}$/.test(t) && !/^[1-9]\d{0,2}\.\d{3}$/.test(t)) {
    normalized = t;
  } else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) {
    normalized = t.replace(/\./g, "");
  } else if (/^\d+$/.test(t)) {
    normalized = t;
  } else return null;
  if (!/^\d+(\.\d{1,6})?$/.test(normalized)) return null;
  const [i, f = ""] = normalized.split(".");
  const value = BigInt(i) * 1_000_000n + BigInt(f.padEnd(6, "0"));
  return value > 0n ? value : null;
}

export async function usdBalance(who: Address): Promise<bigint> {
  return publicClient().readContract({ address: contractAddress("usd"), abi: MockUSDAbi, functionName: "balanceOf", args: [who] });
}

/** Chamado ao enviar (pending) e ao confirmar (success/reverted), para a tela listar o link do explorador. */
export type TxObserver = (hash: Hex, status: "pending" | "success" | "reverted") => void;

async function waitForSuccess(hash: Hex, observe?: TxObserver): Promise<Hex> {
  observe?.(hash, "pending");
  const receipt = await publicClient().waitForTransactionReceipt({ hash });
  observe?.(hash, receipt.status === "success" ? "success" : "reverted");
  if (receipt.status !== "success") throw new Error("A transação foi revertida.");
  return hash;
}

export async function depositFaucet(id: PersonaId, observe?: TxObserver): Promise<Hex> {
  const account = personaAccount(id);
  const wallet = createWalletClient({ account, chain, transport: walletTransport() });
  return waitForSuccess(await wallet.writeContract({ address: contractAddress("usd"), abi: MockUSDAbi, functionName: "faucet" }), observe);
}

export async function withdrawBurn(id: PersonaId, amountUsd6: bigint, observe?: TxObserver): Promise<Hex> {
  if (amountUsd6 <= 0n) throw new Error("Informe um valor maior que zero.");
  const account = personaAccount(id);
  const wallet = createWalletClient({ account, chain, transport: walletTransport() });
  return waitForSuccess(await wallet.writeContract({ address: contractAddress("usd"), abi: MockUSDAbi, functionName: "burn", args: [amountUsd6] }), observe);
}
