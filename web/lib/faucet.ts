import type { Address } from "viem";

/** O faucet da Coinbase (Base Sepolia) libera 0,0001 ETH por pedido. */
export const FAUCET_CLAIM_WEI = 100_000_000_000_000n;
/** Teto de pedidos por reabastecimento (o faucet aceita 1.000 por 24 h). */
export const MAX_CLAIMS_PER_TOPUP = 100;
const BATCH_SIZE = 5;

export type FaucetDeps = {
  getBalance: (address: Address) => Promise<bigint>;
  claim: (address: Address) => Promise<void>;
};

export type EnsureFundedInput = {
  address: Address;
  /** Abaixo disto o reabastecimento é disparado. */
  min: bigint;
  /** Saldo que o reabastecimento tenta alcançar. */
  target: bigint;
  /** Quanto a operação em curso precisa; se o saldo não cobrir, a chamada espera o reabastecimento. */
  need?: bigint;
};

export type EnsureFundedResult = { sufficient: boolean; balance: bigint; claimed: number };

export function claimsNeeded(balance: bigint, target: bigint): number {
  if (balance >= target) return 0;
  const count = (target - balance + FAUCET_CLAIM_WEI - 1n) / FAUCET_CLAIM_WEI;
  return count > BigInt(MAX_CLAIMS_PER_TOPUP) ? MAX_CLAIMS_PER_TOPUP : Number(count);
}

const inFlight = new Map<string, Promise<number>>();

async function refill(input: EnsureFundedInput, balance: bigint, deps: FaucetDeps): Promise<number> {
  const key = input.address.toLowerCase();
  const running = inFlight.get(key);
  if (running) return running;
  const task = (async () => {
    let remaining = claimsNeeded(balance, input.target);
    let claimed = 0;
    while (remaining > 0) {
      const size = Math.min(BATCH_SIZE, remaining);
      const results = await Promise.allSettled(Array.from({ length: size }, () => deps.claim(input.address)));
      const ok = results.filter((r) => r.status === "fulfilled").length;
      claimed += ok;
      if (ok < size) break; // faucet recusou: não insistir
      remaining -= size;
    }
    return claimed;
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

/**
 * Garante saldo de gás numa carteira de servidor. Acima do mínimo não faz nada; abaixo do mínimo mas
 * cobrindo a operação, repõe em segundo plano; sem cobrir a operação, espera o faucet e relê o saldo.
 * Nunca lança por falha do faucet: o chamador decide pelo campo `sufficient`.
 */
export async function ensureFunded(input: EnsureFundedInput, deps: FaucetDeps): Promise<EnsureFundedResult> {
  const need = input.need ?? 0n;
  const balance = await deps.getBalance(input.address);
  if (balance >= input.min && balance >= need) return { sufficient: true, balance, claimed: 0 };

  if (balance >= need) {
    void refill(input, balance, deps).catch(() => undefined);
    return { sufficient: true, balance, claimed: 0 };
  }

  let claimed = 0;
  try {
    claimed = await refill(input, balance, deps);
  } catch {
    // segue com o saldo real
  }
  const after = await deps.getBalance(input.address);
  return { sufficient: after >= need, balance: after, claimed };
}
