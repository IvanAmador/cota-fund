import { describe, expect, it } from "vitest";
import { createBudget } from "@/agent/guards/budget";

describe("createBudget", () => {
  it("limita chamadas diárias sem devolvê-las ao liberar e reinicia no novo dia", () => {
    let now = 0;
    const budget = createBudget({ dailyCalls: 2, maxConcurrent: 1, now: () => now });
    const first = budget.tryReserve();
    expect(first.ok).toBe(true);
    if (first.ok) first.release();
    const second = budget.tryReserve();
    expect(second.ok).toBe(true);
    if (second.ok) second.release();
    expect(budget.tryReserve()).toEqual({ ok: false, reason: "daily" });
    now = 86400000;
    expect(budget.tryReserve().ok).toBe(true);
  });
  it("limita concorrência e libera somente uma vez", () => {
    const budget = createBudget({ dailyCalls: 10, maxConcurrent: 2 });
    const a = budget.tryReserve();
    const b = budget.tryReserve();
    expect(budget.tryReserve()).toEqual({ ok: false, reason: "busy" });
    if (a.ok) { a.release(); a.release(); }
    expect(budget.tryReserve().ok).toBe(true);
    expect(budget.tryReserve()).toEqual({ ok: false, reason: "busy" });
    if (b.ok) b.release();
  });
});
