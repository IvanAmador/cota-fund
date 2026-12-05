import { describe, expect, it } from "vitest";
import { defaultFund } from "./subscribe-default";

describe("fundo inicial da subscrição", () => {
  it("abre no primeiro fundo com capacidade", () => expect(defaultFund([{ index: 0, supply: 200n, authorized: 200n }, { index: 2, supply: 1n, authorized: 1000n }])).toBe(2));
  it("sem capacidade em nenhum, fica no primeiro", () => expect(defaultFund([{ index: 0, supply: 200n, authorized: 200n }, { index: 1, supply: 5n, authorized: 5n }])).toBe(0));
  it("lista vazia cai no fundo 0", () => expect(defaultFund([])).toBe(0));
});
