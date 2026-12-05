import { describe, expect, it } from "vitest";
import { combineFundOffers } from "./market-view";

describe("ofertas de vários fundos", () => {
  it("preserva o fundo de cada oferta mesmo quando os IDs coincidem", () => {
    const rows = combineFundOffers([
      { index: 0, symbol: "CBC", orders: [{ id: 1 }] },
      { index: 1, symbol: "ETHS", orders: [{ id: 1 }] },
    ]);
    expect(rows.map((row) => [row.fundIndex, row.fundSymbol, row.order.id])).toEqual([
      [0, "CBC", 1],
      [1, "ETHS", 1],
    ]);
  });
});
