import { describe, expect, it } from "vitest";
import { buildFunds, fundLabel } from "./funds";

describe("fundos", () => {
  it("deriva a lista do total e usa os símbolos conhecidos", () => {
    expect(buildFunds(2).map(({ index, symbol }) => [index, symbol])).toEqual([[0, "CBC"], [1, "ETHS"]]);
  });
  it("nomeia os três fundos do deploy sem depender do catálogo ao vivo", () => {
    expect(buildFunds(3).map(({ symbol }) => symbol)).toEqual(["CBC", "ETHS", "BTCC"]);
  });
  it("usa fallback legível para fundos sem metadados", () => {
    expect(buildFunds(4)[3]).toEqual({ index: 3, symbol: "Fundo 4", name: "Fundo 4" });
    expect(fundLabel(20)).toBe("Fundo 21");
  });
});
