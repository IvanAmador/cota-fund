import { describe, expect, it } from "vitest";
import { claimsNeeded, ensureFunded, FAUCET_CLAIM_WEI, MAX_CLAIMS_PER_TOPUP, type FaucetDeps } from "./faucet";

const ETH = 10n ** 18n;
const CLAIM = FAUCET_CLAIM_WEI;

function fakeDeps(start: bigint, opts: { failAfter?: number; delayMs?: number } = {}) {
  const state = { balance: start, claims: 0, reads: 0 };
  const deps: FaucetDeps = {
    getBalance: async () => { state.reads++; return state.balance; },
    claim: async () => {
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (opts.failAfter !== undefined && state.claims >= opts.failAfter) throw new Error("faucet indisponivel");
      state.claims++;
      state.balance += CLAIM;
    },
  };
  return { state, deps };
}

describe("claimsNeeded", () => {
  it("arredonda para cima até o alvo", () => {
    expect(claimsNeeded(0n, 5n * CLAIM)).toBe(5);
    expect(claimsNeeded(CLAIM / 2n, CLAIM)).toBe(1);
    expect(claimsNeeded(3n * CLAIM, 3n * CLAIM)).toBe(0);
    expect(claimsNeeded(4n * CLAIM, 3n * CLAIM)).toBe(0);
  });

  it("limita um reabastecimento ao máximo por chamada", () => {
    expect(claimsNeeded(0n, 100n * ETH)).toBe(MAX_CLAIMS_PER_TOPUP);
  });
});

describe("ensureFunded", () => {
  const address = "0x0000000000000000000000000000000000000001" as const;

  it("não pede nada quando o saldo está acima do mínimo", async () => {
    const { state, deps } = fakeDeps(10n * CLAIM);
    const result = await ensureFunded({ address, min: 5n * CLAIM, target: 8n * CLAIM }, deps);
    expect(result).toEqual({ sufficient: true, balance: 10n * CLAIM, claimed: 0 });
    expect(state.claims).toBe(0);
  });

  it("espera o reabastecimento quando o saldo não cobre a operação", async () => {
    const { state, deps } = fakeDeps(CLAIM);
    const result = await ensureFunded({ address, min: 3n * CLAIM, target: 6n * CLAIM, need: 2n * CLAIM }, deps);
    expect(state.claims).toBe(5);
    expect(result.sufficient).toBe(true);
    expect(result.balance).toBe(6n * CLAIM);
    expect(result.claimed).toBe(5);
  });

  it("repõe em segundo plano quando o saldo cobre a operação mas está abaixo do mínimo", async () => {
    const { state, deps } = fakeDeps(2n * CLAIM, { delayMs: 20 });
    const result = await ensureFunded({ address, min: 3n * CLAIM, target: 6n * CLAIM, need: CLAIM }, deps);
    expect(result).toEqual({ sufficient: true, balance: 2n * CLAIM, claimed: 0 });
    expect(state.claims).toBeLessThan(4);
    await new Promise((r) => setTimeout(r, 400));
    expect(state.claims).toBe(4);
  });

  it("junta chamadas simultâneas para o mesmo endereço", async () => {
    const { state, deps } = fakeDeps(0n, { delayMs: 5 });
    const run = () => ensureFunded({ address, min: 2n * CLAIM, target: 4n * CLAIM, need: CLAIM }, deps);
    const results = await Promise.all([run(), run(), run()]);
    expect(state.claims).toBe(4);
    expect(results.every((r) => r.sufficient)).toBe(true);
  });

  it("informa insuficiência quando o faucet falha", async () => {
    const { state, deps } = fakeDeps(0n, { failAfter: 1 });
    const result = await ensureFunded({ address, min: 3n * CLAIM, target: 5n * CLAIM, need: 3n * CLAIM }, deps);
    expect(state.claims).toBe(1);
    expect(result.sufficient).toBe(false);
    expect(result.balance).toBe(CLAIM);
  });

  it("não propaga erro do faucet quando o saldo já cobre a operação", async () => {
    const { deps } = fakeDeps(2n * CLAIM, { failAfter: 0 });
    const result = await ensureFunded({ address, min: 5n * CLAIM, target: 6n * CLAIM, need: CLAIM }, deps);
    expect(result.sufficient).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
  });
});
