import { describe, expect, it } from "vitest";
import { costBasis, positionPnl, sumPositions, type CostEvent, type PositionCost } from "./portfolio-pnl";

const buy = (qty: bigint, amountUsd6: bigint, block = 1n, logIndex = 0): CostEvent => ({ kind: "buy", qty, amountUsd6, block, logIndex });
const out = (qty: bigint, block = 2n, logIndex = 0): CostEvent => ({ kind: "out", qty, block, logIndex });
const unpriced = (qty: bigint, block = 1n, logIndex = 1): CostEvent => ({ kind: "in_unpriced", qty, block, logIndex });
const cost = (pricedQty: bigint, costUsd6: bigint): PositionCost => ({ pricedQty, costUsd6, avgCostUsd6: pricedQty ? costUsd6 / pricedQty : null, unpricedQty: 0n, partial: false });

describe("costBasis", () => {
  it("custo médio simples", () => {
    const c = costBasis([buy(100n, 1_925_000_000n)], 100n);
    expect(c.avgCostUsd6).toBe(19_250_000n);
    expect(c.partial).toBe(false);
  });
  it("cotas recebidas sem preço marcam parcial e o resultado só cobre as cotas com custo", () => {
    const c = costBasis([buy(100n, 1_925_000_000n), unpriced(10n)], 110n);
    expect(c.partial).toBe(true);
    expect(c.pricedQty).toBe(100n);
    const p = positionPnl(110n, 20_413_700n, c);
    expect(p.pnlUsd6).toBe(116_370_000n);
    expect(p.valueUsd6).toBe(2_245_507_000n);
    expect(p.partial).toBe(true);
  });
  it("comprar, enviar tudo e receber tudo sem preço não parece custo completo", () => {
    const c = costBasis([buy(100n, 1_925_000_000n, 1n), out(100n, 2n), unpriced(100n, 3n, 0)], 100n);
    expect(c.pricedQty).toBe(0n);
    expect(c.avgCostUsd6).toBeNull();
    expect(c.partial).toBe(true);
    expect(positionPnl(100n, 20_413_700n, c).pctBps).toBeNull();
  });
  it("venda baixa ao custo médio", () => {
    const c = costBasis([buy(100n, 1_925_000_000n), out(40n)], 60n);
    expect(c.costUsd6).toBe(1_155_000_000n);
    expect(c.pricedQty).toBe(60n);
  });
  it("saída maior que o rastreado não lança", () => {
    const c = costBasis([buy(10n, 200_000_000n), out(20n)], 0n);
    expect(c.pricedQty).toBe(0n);
  });
  it("ordena por bloco e logIndex", () => {
    const ordered = costBasis([buy(100n, 1_925_000_000n, 1n, 0), out(40n, 5n, 2)], 60n);
    const shuffled = costBasis([out(40n, 5n, 2), buy(100n, 1_925_000_000n, 1n, 0)], 60n);
    expect(shuffled).toEqual(ordered);
  });
  it("saída consome primeiro as cotas sem preço", () => {
    const c = costBasis([buy(100n, 1_925_000_000n, 1n, 0), unpriced(10n, 1n, 1), out(10n, 2n, 0)], 100n);
    expect(c.pricedQty).toBe(100n);
    expect(c.unpricedQty).toBe(0n);
    expect(c.partial).toBe(false);
  });
});

describe("positionPnl e sumPositions", () => {
  it("CBC", () => {
    const p = positionPnl(100n, 20_413_700n, cost(100n, 1_925_000_000n));
    expect(p.valueUsd6).toBe(2_041_370_000n);
    expect(p.pnlUsd6).toBe(116_370_000n);
    expect(p.pctBps).toBe(605n);
  });
  it("ETHS", () => {
    const p = positionPnl(35n, 18_320_000n, cost(35n, 651_000_000n));
    expect(p.pnlUsd6).toBe(-9_800_000n);
    expect(p.pctBps).toBe(-151n);
  });
  it("BTCC", () => {
    const p = positionPnl(18n, 21_080_000n, cost(18n, 369_000_000n));
    expect(p.pnlUsd6).toBe(10_440_000n);
    expect(p.pctBps).toBe(283n);
  });
  it("total das três posições", () => {
    const total = sumPositions([
      positionPnl(100n, 20_413_700n, cost(100n, 1_925_000_000n)),
      positionPnl(35n, 18_320_000n, cost(35n, 651_000_000n)),
      positionPnl(18n, 21_080_000n, cost(18n, 369_000_000n)),
    ]);
    expect(total.pnlUsd6).toBe(117_010_000n);
    expect(total.costUsd6).toBe(2_945_000_000n);
    expect(total.pctBps).toBe(397n);
    expect(total.partial).toBe(false);
  });
  it("empate arredonda para longe de zero", () => {
    expect(positionPnl(1n, 20_001n, cost(1n, 20_000n)).pctBps).toBe(1n);
    expect(positionPnl(1n, 19_999n, cost(1n, 20_000n)).pctBps).toBe(-1n);
  });
  it("custo zero e saldo zero não lançam", () => {
    expect(positionPnl(0n, 20_413_700n, costBasis([], 0n)).pctBps).toBeNull();
    expect(sumPositions([]).pctBps).toBeNull();
  });
});
