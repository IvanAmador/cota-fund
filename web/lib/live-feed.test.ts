import { describe, expect, it, vi } from "vitest";
import { blockPages, searchFeed, toRows, type FeedEvent, type FeedName } from "./live-feed";
import type { Address, Hex } from "viem";

const address = "0x1111111111111111111111111111111111111111" as Address;
const context = { symbolOf: (_: string): string | null => "CBC", nameOf: (a: string) => `nome(${a})` };
const ev = (name: FeedName, block: number, logIndex: number, hash: number, args: Record<string, unknown> = {}, addr = address): FeedEvent => ({ name, blockNumber: BigInt(block), logIndex, hash: `0x${hash.toString(16).padStart(64, "0")}` as Hex, args: { from: address, to: address, buyer: address, seller: address, maker: address, who: address, fund: addr, qty: 1n, value: 1n, id: 1n, code: 3, data: 9n, side: 0, ...args }, address: addr });
const run = (fetchPage: (from: bigint, to: bigint) => Promise<FeedEvent[]>, extra: Partial<Parameters<typeof searchFeed>[0]> = {}) => searchFeed({ deps: { fetchPage, blockTime: async () => 123 }, context, latest: 50000n, floor: 0n, onUpdate: () => {}, cancelled: () => false, ...extra });

describe("lista ao vivo", () => {
  it("pagina sem sobrepor nem passar do deploy", () => {
    expect(blockPages(100n, 40n, 25n)).toEqual([{ from: 76n, to: 100n }, { from: 51n, to: 75n }, { from: 40n, to: 50n }]);
    expect(blockPages(100n, 90n, 25n)).toEqual([{ from: 90n, to: 100n }]);
    expect(blockPages(1000n, 0n, 10n, 10)).toHaveLength(10);
  });
  it("agrupa transação e prioriza liquidação", () => {
    const rows = toRows([ev("Transfer", 10, 0, 1), ev("Settled", 10, 1, 1)], context);
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ kind: "Liquidada", tone: "permitido", refusal: false });
  });
  it("classifica ofertas, revogações e recusas", () => {
    const rows = toRows([ev("OrderCreated", 4, 0, 1), ev("Revoked", 3, 0, 2), ev("TransferBlocked", 2, 0, 3), ev("SettlementRefused", 1, 0, 4)], context);
    expect(rows.map(r => [r.tone, r.refusal])).toEqual([["neutro", false], ["neutro", false], ["bloqueado", true], ["bloqueado", true]]);
  });
  it("usa nameOf para fundo desconhecido", () => expect(toRows([ev("Transfer", 1, 0, 1)], { ...context, symbolOf: () => null })[0].text).toContain(`nome(${address})`));
  it("mostra três linhas e segue atrás da última recusa", async () => {
    const update = vi.fn(); const fetch = vi.fn().mockResolvedValueOnce(Array.from({ length: 6 }, (_, i) => ev("Transfer", 50000 - i, 0, i + 1))).mockResolvedValueOnce([ev("TransferBlocked", 999, 0, 7)]);
    const result = await run(fetch, { onUpdate: update });
    expect(result).toMatchObject({ done: true, refusal: { kind: "Bloqueada" } }); expect(result.rows).toHaveLength(3); expect(update.mock.calls[0][0].rows).toHaveLength(3); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("a recusa fica sempre à parte, mesmo quando é o evento mais recente", async () => {
    const fetch = vi.fn().mockResolvedValue([ev("TransferBlocked", 50000, 0, 1), ...Array.from({ length: 4 }, (_, i) => ev("Transfer", 49999 - i, 0, i + 2))]);
    const result = await run(fetch); expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.rows).toHaveLength(3); expect(result.rows.every((row) => !row.refusal)).toBe(true); expect(result.refusal).toMatchObject({ kind: "Bloqueada" });
  });
  it("mantém linhas quando uma página falha", async () => { const fetch = vi.fn().mockResolvedValueOnce([ev("Transfer", 50000, 0, 1)]).mockRejectedValueOnce(new Error()); const result = await run(fetch); expect(result.failed).toBe(true); expect(result.rows).toHaveLength(1); });
  it("deixa timestamp nulo quando bloco falha", async () => { const deps = { fetchPage: async () => [ev("Transfer", 50000, 0, 1)], blockTime: async (): Promise<number> => { throw new Error(); } }; const result = await run(deps.fetchPage, { floor: 49000n, deps }); expect(result.rows[0].timestamp).toBeNull(); });
  it("não atualiza após cancelamento", async () => { const update = vi.fn(); await run(async () => [ev("Transfer", 1, 0, 1)], { onUpdate: update, cancelled: () => true }); expect(update).not.toHaveBeenCalled(); });
});
