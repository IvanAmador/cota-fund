import { describe, expect, it } from "vitest";
import { initialFundParams } from "./reset-params";

describe("initialFundParams", () => {
  it("restaura os valores reais do Deploy/Seed por fundo", () => {
    expect(initialFundParams(0)?.maxBps).toBe(5000);
    expect(initialFundParams(1)?.maxBps).toBe(5000);
    expect(initialFundParams(2)?.maxBps).toBe(1000);
    for (const fund of [0, 1, 2]) {
      expect(initialFundParams(fund)?.lockupSeconds).toBe(180n);
      expect(initialFundParams(fund)?.attestedMaxUsd6).toBe(100_000_000_000n);
    }
  });
  it("não conhece fundos criados depois do Seed", () => {
    expect(initialFundParams(3)).toBeUndefined();
    expect(initialFundParams(-1)).toBeUndefined();
  });
});
