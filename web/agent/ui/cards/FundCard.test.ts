import { expect, it } from "vitest";
import { fundRows } from "./FundCard";

it("formata valores e trata campos ausentes", () => {
  expect(fundRows({ totalSupply: "1234", nav: { usd6: "1234567", fresh: true }, navSource: "Chainlink" })).toEqual(expect.arrayContaining([["Cotas emitidas", "1.234"], ["NAV", "US$ 1,23"], ["Fonte do NAV", "Chainlink"], ["NAV atualizado", "Sim"]]));
  expect(fundRows({})).toEqual(expect.arrayContaining([["NAV", "Não disponível"], ["NAV atualizado", "Não disponível"]]));
});

it("exibe reais apenas com retrato válido", () => {
  const data = { nav: { usd6: "1000000" }, cambio: { taxaE6: "5000000", fonteTs: 1796250607, estado: "desatualizado" } };
  expect(fundRows(data)).toContainEqual(["NAV", "US$ 1,00 · R$ 5,00"]);
  expect(fundRows({ ...data, cambio: { ...data.cambio, fonteTs: NaN } })).toContainEqual(["NAV", "US$ 1,00"]);
});
