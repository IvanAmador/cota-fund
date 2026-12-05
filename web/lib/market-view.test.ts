import { describe, expect, it } from "vitest";
import { calculationRows, formatUsd, isPriceInBand, offerActions, offerState, parsePrice, priceBand, stateSeal, USD_SCALE } from "./market-view";
import { penaltyNote } from "./market-view";

describe("lógica de apresentação do mercado", () => {
  it("interpreta preços com vírgula ou ponto", () => {
    expect(parsePrice("20,40")).toBe(20_400_000n);
    expect(parsePrice("20.40")).toBe(20_400_000n);
    expect(parsePrice("20.1234567")).toBeNull();
  });

  it("formata tUSD e calcula a faixa do NAV", () => {
    expect(formatUsd(20_400_000n)).toBe("US$ 20,40");
    expect(formatUsd(-1_000_000n)).toBe("-US$ 1,00");
    expect(priceBand(20n * USD_SCALE, 1_000n)).toEqual({ minimum: 18n * USD_SCALE, maximum: 22n * USD_SCALE });
    expect(isPriceInBand(18n * USD_SCALE, 20n * USD_SCALE, 1_000n)).toBe(true);
  });

  it("monta a memória de cálculo dos valores âncora a partir da Quote", () => {
    const rows = calculationRows({ gross: 408_000_000n, spread: 4_080_000n, penalty: 8_160_000n, buyerPays: 412_080_000n, sellerReceives: 399_840_000n, treasuryAmount: 12_240_000n });
    expect(rows.map((row) => formatUsd(row.value))).toEqual(["US$ 408,00", "US$ 4,08", "US$ 412,08", "US$ 8,16", "US$ 399,84", "US$ 12,24"]);
  });

  it("mapeia estado e ações por maker/persona", () => {
    expect(offerState(0)).toBe("Aberta");
    expect(stateSeal("Expirada")).toBe("desatualizado");
    expect(offerActions("Aberta", true, false)).toMatchObject({ canCancel: true, canAccept: false });
    expect(offerActions("Aberta", false, false)).toMatchObject({ canAccept: true, canCancel: false });
  });

  it("o estado vem do contrato, mesmo com recusa anterior", () => {
    expect([0, 1, 2, 3].map(offerState)).toEqual(["Aberta", "Liquidada", "Cancelada", "Expirada"]);
    expect(offerActions(offerState(0), false, false).canAccept).toBe(true);
    expect(offerActions(offerState(0), true, false).canCancel).toBe(true);
  });
});

describe("regra da penalidade", () => {
  const base = { penaltyBps: 200, penaltyAgeSecs: 600n, qty: 3n };
  it("explica a penalidade", () => {
    expect(penaltyNote({ ...base, youngQty: 2n })).toBe("2% sobre cotas com menos de 10 min: 2 de 3 nesta oferta");
    expect(penaltyNote({ ...base, youngQty: 0n })).toBe("Nenhuma cota recente: sem penalidade (2% para cotas com menos de 10 min)");
  });
  it("usa as notas de spread e penalidade na memória de cálculo", () => {
    const quote = { gross: 408_000_000n, spread: 4_080_000n, penalty: 8_160_000n, buyerPays: 412_080_000n, sellerReceives: 399_840_000n, treasuryAmount: 12_240_000n };
    const rows = calculationRows(quote, { spread: "1% do bruto · pago pelo comprador", penalty: "regra" });
    expect(rows.find((r) => r.label === "Spread")?.note).toBe("1% do bruto · pago pelo comprador");
    expect(rows.find((r) => r.label === "Penalidade")?.note).toBe("regra");
    expect(calculationRows(quote).find((r) => r.label === "Penalidade")?.note).toBe("Paga pelo vendedor");
  });
});
