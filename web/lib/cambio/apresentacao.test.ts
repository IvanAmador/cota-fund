import { expect, it } from "vitest";
import { apresentar } from "./apresentacao";
it("apresenta valores conforme tipo e moeda", () => {
  const base = { taxaE6: 5_000_000n, tusd: "US$ 1,00" };
  expect(apresentar(1_000_000n, { ...base, tipo: "consulta", moeda: "tUSD" })).toEqual({ principal: "US$ 1,00", secundario: null });
  expect(apresentar(1_000_000n, { ...base, tipo: "consulta", moeda: "BRL" })).toEqual({ principal: "R$ 5,00", secundario: "US$ 1,00" });
  for (const moeda of ["tUSD", "BRL"] as const) expect(apresentar(1_000_000n, { ...base, tipo: "transacao", moeda })).toEqual({ principal: "US$ 1,00", secundario: "R$ 5,00" });
  expect(apresentar(1n, { ...base, tipo: "consulta", moeda: "BRL", taxaE6: null })).toEqual({ principal: "US$ 1,00", secundario: null });
});
