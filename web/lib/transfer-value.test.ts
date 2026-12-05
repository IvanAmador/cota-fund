import { describe, expect, it } from "vitest";
import { formatTransferValue } from "./transfer-value";

describe("formatTransferValue", () => {
  it("calcula e formata o valor em tUSD", () => {
    expect(formatTransferValue(10n, { usd6: 20_000_000n, fresh: true }))
      .toBe("Valor estimado: US$ 200,00 (10 cotas × US$ 20,00 NAV)");
  });

  it("inclui reais quando há taxa", () => {
    expect(formatTransferValue(10n, { usd6: 20_000_000n, fresh: true }, 5_000_000n)).toBe("Valor estimado: US$ 200,00 (R$ 1.000,00) (10 cotas × US$ 20,00 NAV)");
  });

  it("usa o singular com uma cota", () => {
    expect(formatTransferValue(1n, { usd6: 20_000_000n, fresh: true }))
      .toBe("Valor estimado: US$ 20,00 (1 cota × US$ 20,00 NAV)");
  });

  it("mantém precisão com valores maiores que o limite seguro de Number", () => {
    expect(formatTransferValue(9_007_199_254_740_993n, { usd6: 1_000_000n, fresh: true }))
      .toBe("Valor estimado: US$ 9.007.199.254.740.993,00 (9.007.199.254.740.993 cotas × US$ 1,00 NAV)");
  });

  it("não estima sem NAV fresco", () => {
    expect(formatTransferValue(10n, { usd6: 20_000_000n, fresh: false })).toBe("NAV indisponível — valor não estimado");
    expect(formatTransferValue(10n)).toBe("NAV indisponível — valor não estimado");
  });
});
