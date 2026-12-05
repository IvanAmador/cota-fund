import { expect, it } from "vitest";
import { listFundsTool } from "./funds";
import { testReadDeps } from "./test-deps";

it("retorna os índices, símbolos e nomes do catálogo", async () => {
  const deps = testReadDeps({ catalog: async () => [{ index: 2, symbol: "BTCC", name: "Bitcoin" }] });
  expect(await listFundsTool(deps)).toEqual([{ fundIndex: 2, symbol: "BTCC", name: "Bitcoin" }]);
});

it("não expõe falhas de leitura do catálogo", async () => {
  const deps = testReadDeps({ catalog: async () => { throw new Error("erro privado"); } });
  expect(await listFundsTool(deps)).toEqual({ status: "unverified", message: "Não foi possível verificar." });
});
