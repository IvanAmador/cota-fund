import { describe, expect, it } from "vitest";
import { parseTaxaE6, usd6ParaCentavos, usd6ParaBrl6, formatBrl, formatTaxa, dataSaoPaulo } from "./convert";
describe("conversão", () => {
  it("valida e trunca taxas", () => {
    expect(parseTaxaE6("5.6173")).toBe(5_617_300n);
    expect(parseTaxaE6("5.61730099")).toBe(5_617_300n);
    for (const ruim of ["", "-5", "abc", "0.4", "101", "5,61", "1e3", "100.0000001"]) expect(parseTaxaE6(ruim)).toBeNull();
  });
  it("arredonda com sinal e formata sem perder precisão", () => {
    expect(usd6ParaCentavos(100_000_000n, 5_617_300n)).toBe(56_173n);
    expect(usd6ParaCentavos(5_000n, 1_000_000n)).toBe(1n);
    expect(usd6ParaCentavos(-5_000n, 1_000_000n)).toBe(-1n);
    expect(usd6ParaBrl6(-1n, 500_000n)).toBe(-1n);
    expect(formatBrl(100_000_000n, 5_617_300n)).toBe("R$ 561,73");
    expect(formatBrl(-1_000_000n, 1_000_000n)).toBe("−R$ 1,00");
    expect(formatBrl(9_007_199_254_740_993_000_000n, 1_000_000n)).toBe("R$ 9.007.199.254.740.993,00");
    expect(formatTaxa(5_617_300n)).toBe("R$ 5,6173");
  });
  it("usa a data de São Paulo", () => {
    expect(dataSaoPaulo(1796250607)).toBe("2026-12-02");
    expect(dataSaoPaulo(Date.UTC(2026, 11, 3, 1) / 1000)).toBe("2026-12-02");
  });
});
