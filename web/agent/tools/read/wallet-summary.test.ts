import { expect, it, vi } from "vitest";
import { getWalletSummaryTool } from "./wallet-summary";
import { testReadDeps } from "./test-deps";

const address = "0x0000000000000000000000000000000000000001" as const;
it("resume saldo e fundos com NAV fresco", async () => {
  const deps = testReadDeps({ catalog: vi.fn().mockResolvedValue([{ index: 0, symbol: "CBC", name: "Fundo" }, { index: 1, symbol: "ETHS", name: "Outro" }]), allowances: vi.fn().mockResolvedValue({ usdBalance: 5000000n }), wallet: vi.fn().mockImplementation(async (index: number) => ({ balance: 2n, released: 1n, nextRelease: 60n, nav: { usd6: 3000000n, fresh: index === 0 } })) });
  const result = await getWalletSummaryTool(deps, { address });
  expect(result).toMatchObject({ usdBalance: "5000000", funds: [{ symbol: "CBC", balance: "2", released: "1", locked: "1", nextRelease: "60", navUsd6: "3000000", valorEstimadoUsd6: "6000000" }, { symbol: "ETHS", balance: "2" }] });
  if ("funds" in result) expect(result.funds[1]).not.toHaveProperty("valorEstimadoUsd6");
  expect(result).not.toHaveProperty("patrimonioTotalUsd6");
});
it("soma saldo e todos os fundos quando o NAV está fresco", async () => {
  const deps = testReadDeps({ catalog: vi.fn().mockResolvedValue([{ index: 0, symbol: "CBC", name: "Fundo" }, { index: 1, symbol: "ETHS", name: "Outro" }]), allowances: vi.fn().mockResolvedValue({ usdBalance: 5000000n }), wallet: vi.fn().mockImplementation(async (index: number) => ({ balance: 2n, released: 1n, nextRelease: 60n, nav: { usd6: BigInt(index + 3) * 1000000n, fresh: true } })) });
  expect(await getWalletSummaryTool(deps, { address })).toHaveProperty("patrimonioTotalUsd6", "19000000");
});
it("oculta erros de leitura", async () => {
  const deps = testReadDeps({ catalog: vi.fn().mockRejectedValue(new Error("segredo")) });
  expect(await getWalletSummaryTool(deps, { address })).toEqual({ status: "unverified" });
});
