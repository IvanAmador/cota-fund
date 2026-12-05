import { describe, expect, it } from "vitest";
import { calculateSubscription, formatUsd6, subscriptionMaxPayment } from "./subscribe-view";

const good = {
  qty: 50n, navUsd6: 20_000_000n, navFresh: true, navSource: 1, navTs: 100n, now: 100n,
  attestedMaxUsd6: 205_000_000_000n, attestationValid: true, validUntil: 200n,
  supply: 10_000n, authorizedShares: 12_000n, approved: true,
};

describe("cálculo e bloqueios da subscrição", () => {
  it("calcula pagamento, emissão e folga depois da compra", () => {
    expect(calculateSubscription(good)).toMatchObject({ paymentUsd6: 1_000_000_000n, issuedAfterUsd6: 201_000_000_000n, headroomAfterUsd6: 4_000_000_000n, headroomAfterShares: 200n, block: null });
    expect(formatUsd6(1_000_000_000n)).toBe("US$ 1.000,00");
    expect(formatUsd6(-1_000_000n)).toBe("-US$ 1,00");
  });
  it("com supply zero o preço é o valor inicial e a capacidade restante é o teto", () => {
    const first = calculateSubscription({ ...good, supply: 0n, navUsd6: 10_000_000n, qty: 100n, authorizedShares: 1000n });
    expect(first).toMatchObject({ paymentUsd6: 1_000_000_000n, remainingShares: 1000n, block: null });
  });
  it("bloqueia por capacidade antes do lastro e informa as cotas restantes", () => {
    const over = calculateSubscription({ ...good, supply: 900n, authorizedShares: 1000n, qty: 101n, attestedMaxUsd6: 1n });
    expect(over.block).toBe("CAPACITY_EXCEEDED");
    expect(over.remainingShares).toBe(100n);
  });
  it("mostra para onde vai o dinheiro: percentuais nos ativos e o resto em caixa", () => {
    const { allocation } = calculateSubscription({ ...good, qty: 10n, weightsBps: [2500, 2500] });
    expect(allocation.assetUsd6).toEqual([50_000_000n, 50_000_000n]);
    expect(allocation.assetPercents).toEqual([25, 25]);
    expect(allocation.cashUsd6).toBe(100_000_000n);
    expect(allocation.cashPercent).toBe(50);
  });
  it.each([
    [{ qty: 0n }, "INVALID_QUANTITY"], [{ navFresh: false }, "ORACLE_STALE"],
    [{ navSource: 2 }, "ORACLE_FALLBACK"], [{ attestationValid: false }, "ATTESTATION_EXPIRED"],
    [{ qty: 251n }, "OVER_COLLATERAL"], [{ qty: 2_001n }, "CAPACITY_EXCEEDED"], [{ approved: false }, "PERSONA_NOT_APPROVED"],
    [{ complianceFailure: { code: 5, data: 1n } }, "COMPLIANCE"],
  ] as const)("identifica %s", (change, expected) => {
    expect(calculateSubscription({ ...good, ...change }).block).toBe(expected);
  });
});

describe("subscriptionMaxPayment", () => {
  it("dá 0,5% de tolerância arredondando para cima", () => {
    expect(subscriptionMaxPayment(20_010_000n)).toBe(20_110_050n);
    expect(subscriptionMaxPayment(1n)).toBe(2n);
    expect(subscriptionMaxPayment(0n)).toBe(0n);
  });
});

describe("saldo de tUSD na subscrição", () => {
  it("sem tUSD bloqueia a subscrição", () => {
    expect(calculateSubscription({ ...good, usdBalance: 999_999_999n }).block).toBe("INSUFFICIENT_TUSD");
    expect(calculateSubscription({ ...good, usdBalance: 1_000_000_000n }).block).toBeNull();
  });
  it("saldo é avaliado por último", () => {
    expect(calculateSubscription({ ...good, usdBalance: 0n, approved: false }).block).toBe("PERSONA_NOT_APPROVED");
  });
});
