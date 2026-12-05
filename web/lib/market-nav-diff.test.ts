import { describe, expect, it } from "vitest";
import { formatNavDiff, pickOrder, settlementQuote } from "./market-view";

describe("formatNavDiff", () => {
  it("mostra ágio, deságio e igualdade", () => {
    expect(formatNavDiff(10_250_000n, 10_000_000n)).toBe("+2,50% vs. NAV");
    expect(formatNavDiff(9_900_000n, 10_000_000n)).toBe("−1,00% vs. NAV");
    expect(formatNavDiff(10_000_000n, 10_000_000n)).toBe("0,00% vs. NAV");
    expect(formatNavDiff(10_000_001n, 10_000_000n)).toBe("0,00% vs. NAV");
  });
  it("não calcula sem NAV", () => {
    expect(formatNavDiff(1n, 0n)).toBeNull();
  });
});

describe("pickOrder", () => {
  const orders = [{ id: 3n, status: 1 }, { id: 2n, status: 2 }, { id: 1n, status: 0 }];
  it("sem escolha usa a primeira aberta", () => {
    expect(pickOrder(orders)?.id).toBe(1n);
    expect(pickOrder(orders.slice(0, 2))).toBeUndefined();
  });
  it("mantém a oferta liquidada escolhida e troca a cancelada", () => {
    expect(pickOrder(orders, 3n)?.id).toBe(3n);
    expect(pickOrder(orders, 2n)?.id).toBe(1n);
  });
  it("não troca de oferta enquanto a escolhida não carregou", () => {
    expect(pickOrder(orders, 9n)).toBeUndefined();
  });
});

describe("settlementQuote", () => {
  it("reconstrói spread e penalidade", () => {
    expect(settlementQuote(2n, 10n, { buyerPays: 21n, sellerReceives: 18n, treasuryAmount: 3n }))
      .toEqual({ gross: 20n, spread: 1n, penalty: 2n, buyerPays: 21n, sellerReceives: 18n, treasuryAmount: 3n });
  });
});
