import { describe, expect, it } from "vitest";
import { linhaHistorica } from "./evidencia";

const timestamp = Date.UTC(2026, 11, 2, 15) / 1000;
const entry = { timestamp, buyerPays: 100_000_000n, sellerReceives: 98_000_000n, treasuryAmount: 2_000_000n };
const taxas = { "2026-12-02": { taxaE6: "5617300", dataEfetiva: "2026-12-02" } };
describe("linha histórica", () => {
  it("mostra os três valores da liquidação", () => {
    expect(linhaHistorica(entry, taxas)).toBe("No câmbio de 02/12: comprador R$ 561,73 · vendedor R$ 550,50 · tesouraria R$ 11,23");
  });
  it("omite quando falta horário, qualquer valor ou taxa", () => {
    expect(linhaHistorica({ ...entry, timestamp: 0 }, taxas)).toBeNull();
    for (const field of ["buyerPays", "sellerReceives", "treasuryAmount"] as const) expect(linhaHistorica({ ...entry, [field]: undefined }, taxas)).toBeNull();
    expect(linhaHistorica(entry, {})).toBeNull();
  });
  it("mostra a data efetiva anterior em fim de semana", () => {
    const saturday = Date.UTC(2026, 10, 28, 15) / 1000;
    expect(linhaHistorica({ ...entry, timestamp: saturday }, { "2026-11-28": { taxaE6: "5617300", dataEfetiva: "2026-11-27" } })).toContain("27/11");
  });
});
