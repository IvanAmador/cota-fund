import { describe, expect, it, vi } from "vitest";
import { getFundOverviewTool } from "./overview";
import type { FundPublic, ReadDeps } from "./deps";
import { testReadDeps } from "./test-deps";

const fund: FundPublic = { index: 1, symbol: "ABC", name: "Fundo", totalSupply: 50n, authorizedShares: 100n, maxBps: 250, lockupSeconds: 60n, nav: { usd6: 42n, timestamp: 123, fresh: true, source: 1 }, plUsd6: 80n, cashUsd6: 10n };
function deps(): ReadDeps {
  return testReadDeps({ catalog: async () => [{ index: 1, symbol: "ABC", name: "Fundo" }], fundPublic: vi.fn().mockResolvedValue(fund) });
}
describe("getFundOverviewTool", () => {
  it("retorna dados públicos serializados do fundo", async () => {
    const d = deps();
    expect(await getFundOverviewTool(d, { fundIndex: 1 })).toMatchObject({ index: 1, totalSupply: "50", authorizedShares: "100", nav: { usd6: "42", fresh: true }, navSource: "Chainlink" });
    expect(d.fundPublic).toHaveBeenCalledWith(1);
    expect(d.wallet).not.toHaveBeenCalled();
  });
  it("usa o primeiro fundo quando índice é omitido", async () => {
    expect(await getFundOverviewTool(deps(), {})).toMatchObject({ index: 1 });
  });
  it("abstém-se em falha de leitura", async () => {
    const d = deps(); d.fundPublic = vi.fn().mockRejectedValue(new Error("RPC"));
    expect(await getFundOverviewTool(d, { fundIndex: 1 })).toEqual({ status: "unverified", message: "Não foi possível verificar." });
  });
});
