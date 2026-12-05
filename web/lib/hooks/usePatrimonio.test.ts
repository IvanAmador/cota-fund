import { describe, expect, it } from "vitest";
import { sumPatrimonio } from "./usePatrimonio";

const funds = [
  { index: 0, symbol: "CBC", balance: 100n, navUsd6: 20_413_700n, fresh: true },
  { index: 1, symbol: "ETHS", balance: 35n, navUsd6: 18_320_000n, fresh: true },
  { index: 2, symbol: "BTCC", balance: 18n, navUsd6: 21_080_000n, fresh: true },
];
describe("sumPatrimonio", () => {
  it("soma tUSD e fundos frescos", () => {
    expect(sumPatrimonio(8_412_500_000n, funds)).toMatchObject({ totalUsd6: 11_474_510_000n, partial: false });
  });
  it("exclui fundos desatualizados", () => {
    const result = sumPatrimonio(8_412_500_000n, [funds[0], { ...funds[1], fresh: false }, funds[2]]);
    expect(result.totalUsd6).toBe(10_833_310_000n);
    expect(result.partial).toBe(true);
    expect(result.porFundo[1].valueUsd6).toBeNull();
  });
  it("marca tUSD indisponível como parcial", () => {
    expect(sumPatrimonio(null, funds)).toMatchObject({ totalUsd6: 3_062_010_000n, partial: true });
    expect(sumPatrimonio(null, [])).toMatchObject({ totalUsd6: null, partial: true });
  });
  it("preserva saldo zero", () => {
    expect(sumPatrimonio(0n, [{ ...funds[0], balance: 0n }]).porFundo[0].valueUsd6).toBe(0n);
  });
});
