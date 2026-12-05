import { describe, expect, it, vi } from "vitest";
import { testReadDeps } from "./read/test-deps";
import { proposeTransferTool } from "./propose/transfer";
const from = "0x0000000000000000000000000000000000000001" as const;
const to = "0x0000000000000000000000000000000000000002";
describe("proposta no servidor", () => {
  it("relê saldo liberado e usa a conta do contexto", async () => {
    const wallet = vi.fn().mockResolvedValue({ balance: 100n, released: 1n });
    const deps = testReadDeps({ catalog: async () => [{ index: 0, symbol: "F", name: "Fundo" }], wallet });
    expect(await proposeTransferTool(deps, { route: "/", address: from }, { fundIndex: 0, to, quantity: "2", released: "100", from: to })).toMatchObject({ status: "rejected" });
    expect(wallet).toHaveBeenCalledWith(0, from);
    expect(await proposeTransferTool(deps, { route: "/", address: from }, { fundIndex: 0, to, quantity: "1", from: to })).toMatchObject({ status: "proposal", intent: { from, quantity: "1" } });
  });
  it("recusa falha de leitura", async () => {
    const deps = testReadDeps({ catalog: async () => { throw Error(); } });
    expect(await proposeTransferTool(deps, { route: "/", address: from }, {})).toEqual({ status: "rejected", reason: "Não foi possível verificar." });
  });
});
