import { expect, it } from "vitest";
import { portfolioView } from "./portfolio-view";

it("separa fundos sem posição e soma valores disponíveis com o saldo", () => {
  const view = portfolioView({ usdBalance: "5000000", asOf: 1704110400000, funds: [
    { symbol: "BTCC", name: "Bitcoin", balance: "0", released: "0", locked: "0", nextRelease: "0", valorEstimadoUsd6: "0" },
    { symbol: "CBC", name: "Fundo", balance: "2", released: "1", locked: "1", nextRelease: "60", valorEstimadoUsd6: "3000000" },
    { symbol: "ETHS", name: "Outro", balance: "43", released: "43", locked: "0", nextRelease: "0", valorEstimadoUsd6: "862000000" },
  ] });
  expect(view?.balance).toBe("US$ 5,00");
  expect(view?.funds.map(fund => fund.symbol)).toEqual(["CBC", "ETHS"]);
  expect(view?.emptyFunds.map(fund => fund.symbol)).toEqual(["BTCC"]);
  expect(view?.funds[0].release).toContain("2024");
  expect(view?.funds[0].hasLocked).toBe(true);
  expect(view?.funds[1].hasLocked).toBe(false);
  expect(view?.fundsTotal).toBe("US$ 865,00");
  expect(view?.totalWealth).toBe("US$ 870,00");
});

it("omite totais quando há posição sem valor estimado", () => {
  const view = portfolioView({ usdBalance: "5000000", asOf: 1704110400000, funds: [{ symbol: "ETHS", name: "Outro", balance: "1", released: "1", locked: "0", nextRelease: "0" }] });
  expect(view?.funds[0].value).toBe("Não disponível");
  expect(view?.fundsTotal).toBeNull();
  expect(view?.totalWealth).toBeNull();
  expect(portfolioView({ usdBalance: "inválido", funds: [] })).toBeNull();
});

it("exige valor estimado também para fundo sem posição", () => {
  const view = portfolioView({ usdBalance: "0", asOf: 1704110400000, funds: [{ symbol: "BTCC", name: "Bitcoin", balance: "0", released: "0", locked: "0", nextRelease: "0" }] });
  expect(view?.emptyFunds).toHaveLength(1);
  expect(view?.fundsTotal).toBeNull();
  expect(view?.totalWealth).toBeNull();
});

it("usa retrato válido e ignora retrato corrompido", () => {
  const base = { usdBalance: "1000000", asOf: 1704110400000, funds: [] };
  expect(portfolioView(base)).not.toHaveProperty("cambio");
  expect(portfolioView({ ...base, cambio: { taxaE6: "5000000", fonteTs: 1796250607, estado: "atual" } })).toMatchObject({ balanceBrl: "R$ 5,00", cambio: expect.stringContaining("02/12") });
  expect(portfolioView({ ...base, cambio: { taxaE6: "abc", fonteTs: 1, estado: "atual" } })).not.toHaveProperty("cambio");
});
