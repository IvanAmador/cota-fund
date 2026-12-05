import { afterEach, describe, expect, it, vi } from "vitest";
import { comHorarios, eventosEmBrl, resultadoBrl } from "./portfolio-brl";
import { costBasis, type CostEvent } from "./portfolio-pnl";

const t1 = Date.UTC(2026, 11, 2, 15) / 1000;
const t2 = Date.UTC(2026, 11, 3, 15) / 1000;
const taxas = { "2026-12-02": { taxaE6: "5000000", dataEfetiva: "2026-12-02" }, "2026-12-03": { taxaE6: "6000000", dataEfetiva: "2026-12-03" } };
const buy = (block: bigint, timestamp: number, amountUsd6 = 100_000_000n): CostEvent => ({ kind: "buy", qty: 10n, amountUsd6, block, logIndex: 0, timestamp });
afterEach(() => vi.useRealTimers());
describe("custo histórico em reais", () => {
  it("calcula resultado ao câmbio atual sobre custo histórico", () => {
    const events = eventosEmBrl([buy(1n, t1)], taxas)!;
    const cost = costBasis(events, 10n);
    expect(cost.costUsd6).toBe(500_000_000n);
    expect(resultadoBrl(10n, 11_000_000n, 6_000_000n, cost).pnlUsd6).toBe(160_000_000n);
  });
  it("mantém custo médio com duas datas e baixa parcial", () => {
    const out: CostEvent = { kind: "out", qty: 5n, block: 3n, logIndex: 0 };
    const incoming: CostEvent = { kind: "in_unpriced", qty: 2n, block: 4n, logIndex: 0 };
    const events = eventosEmBrl([buy(1n, t1), buy(2n, t2), out, incoming], taxas)!;
    expect(events[2]).toBe(out); expect(events[3]).toBe(incoming);
    const cost = costBasis(events, 17n);
    expect(cost.costUsd6).toBe(825_000_000n);
    expect(cost.avgCostUsd6).toBe(55_000_000n);
    expect(cost.unpricedQty).toBe(2n);
  });
  it("recusa compra sem taxa ou horário", () => {
    expect(eventosEmBrl([buy(1n, t1), buy(2n, t2)], { "2026-12-02": taxas["2026-12-02"] })).toBeNull();
    expect(eventosEmBrl([{ kind: "buy", qty: 1n, amountUsd6: 1n, block: 1n, logIndex: 0 }], taxas)).toBeNull();
  });
  it("lê 200 blocos distintos uma vez, com no máximo quatro leituras simultâneas", async () => {
    let active = 0; let maximum = 0;
    const read = vi.fn(async (_block: bigint) => { active++; maximum = Math.max(active, maximum); await Promise.resolve(); active--; return t1; });
    const input = Array.from({ length: 200 }, (_, i) => buy(BigInt(i + 1), 0));
    const result = await comHorarios({ 0: input, 1: [input[0]] }, read);
    expect(read).toHaveBeenCalledTimes(200); expect(maximum).toBeLessThanOrEqual(4);
    expect(result[0]).toHaveLength(200); expect(result[1][0]).toMatchObject({ timestamp: t1 });
    expect(input[0]).toMatchObject({ timestamp: 0 });
  });
  it("encerra leitura que nunca resolve após 30 segundos", async () => {
    vi.useFakeTimers();
    const promise = comHorarios({ 0: [buy(1n, 0)] }, () => new Promise<number>(() => {}));
    const assertion = expect(promise).rejects.toThrow("Tempo limite");
    await vi.advanceTimersByTimeAsync(30_000); await assertion;
  });
});
