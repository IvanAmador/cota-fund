import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { comReais } from "./cambio";
import { createAgentTools } from "../index";
import { testReadDeps } from "./test-deps";
import { getFundOverviewTool } from "./overview";
const cotacao = { estado: "atual" as const, taxaE6: "5000000", fonteTs: 1796250607, obtidoEm: 1 };
it("acrescenta saldo e valores dos fundos sem alterar originais", () => {
  const original = { usdBalance: "1000000", patrimonioTotalUsd6: "4000000", funds: [{ navUsd6: "2000000", valorEstimadoUsd6: "3000000" }] };
  expect(comReais("getWalletSummary", original, cotacao)).toMatchObject({ ...original, usdBalanceBrl: "R$ 5,00", patrimonioTotalBrl: "R$ 20,00", funds: [{ ...original.funds[0], navBrl: "R$ 10,00", valorEstimadoBrl: "R$ 15,00" }], cambio: { taxaE6: "5000000", fonteTs: cotacao.fonteTs, estado: "atual" } });
  expect(original.funds[0]).not.toHaveProperty("navBrl");
  expect(comReais("getWalletSummary", { usdBalance: "1000000", funds: [] }, cotacao)).not.toHaveProperty("patrimonioTotalBrl");
});
it("acrescenta NAV, patrimônio e caixa do fundo", () => {
  expect(comReais("getFundOverview", { nav: { usd6: "1000000" }, plUsd6: "2000000", cashUsd6: "3000000" }, cotacao)).toMatchObject({ nav: { usd6: "1000000", brl: "R$ 5,00" }, plUsd6: "2000000", plBrl: "R$ 10,00", cashUsd6: "3000000", cashBrl: "R$ 15,00" });
});
it("acrescenta referência e preços de ofertas", () => {
  expect(comReais("listOffers", { reference: { navUsd6: "1000000", bandMinUsd6: "1000000", bandMaxUsd6: "2000000" }, offers: [{ priceUsd6: "3000000" }] }, cotacao)).toMatchObject({ reference: { navUsd6: "1000000", navBrl: "R$ 5,00", bandMinBrl: "R$ 5,00", bandMaxBrl: "R$ 10,00" }, offers: [{ priceUsd6: "3000000", priceBrl: "R$ 15,00" }] });
});
it("acrescenta preço e todos os valores da análise", () => {
  const quote = Object.fromEntries(["gross", "spread", "penalty", "buyerPays", "sellerReceives", "treasury"].map(k => [k + "Usd6", "1000000"]));
  const result = comReais("analyzeOffer", { offer: { priceUsd6: "1000000" }, quote }, cotacao);
  expect(result.offer).toMatchObject({ priceUsd6: "1000000", priceBrl: "R$ 5,00" });
  for (const k of ["gross", "spread", "penalty", "buyerPays", "sellerReceives", "treasury"]) expect(result.quote).toHaveProperty(k + "Brl", "R$ 5,00");
});
it("preserva resultados não verificados, indisponíveis e valores inválidos", () => {
  const unverified = { status: "unverified", message: "erro" }; expect(comReais("getFundOverview", unverified, cotacao)).toEqual(unverified);
  const original = { nav: { usd6: "abc" }, plUsd6: "1e3" }; expect(comReais("getFundOverview", original, { estado: "indisponivel" })).toEqual(original);
  expect(comReais("getFundOverview", original, cotacao)).toMatchObject(original); expect(comReais("getFundOverview", original, cotacao).nav).not.toHaveProperty("brl");
});
it("sem opção de câmbio mantém resultado da ferramenta", async () => {
  const fund = { index: 0, symbol: "ABC", name: "Fundo", totalSupply: 50n, authorizedShares: 100n, maxBps: 250, lockupSeconds: 60n, nav: { usd6: 42n, timestamp: 123, fresh: true, source: 1 }, plUsd6: 80n, cashUsd6: 10n };
  const deps = testReadDeps({ catalog: async () => [{ index: 0, symbol: "ABC", name: "Fundo" }], fundPublic: async () => fund }); const tool = createAgentTools(deps, { route: "/" }).getFundOverview;
  expect(await tool.execute!({ fundIndex: 0 }, { toolCallId: "1", messages: [], context: {} })).toEqual(await getFundOverviewTool(deps, { fundIndex: 0 }));
});
it("não importa o servidor de câmbio no código compartilhado", () => {
  const scan = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? scan(join(dir, entry.name)) : /\.[jt]sx?$/.test(entry.name) && !/\.test\.[jt]sx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
  for (const file of ["agent", "components", "lib"].flatMap(scan)) expect(readFileSync(file, "utf8"), file).not.toMatch(/(?:from\s*|import\s*\()\s*["'][^"']*cambio\/server["']/);
});
