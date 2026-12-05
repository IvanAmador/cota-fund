export function createBudget(opts: { dailyCalls: number; maxConcurrent: number; now?: () => number }) {
  const now = opts.now ?? Date.now;
  let day = Math.floor(now() / 86400000);
  let calls = 0;
  let concurrent = 0;
  return {
    tryReserve(): { ok: true; release(): void } | { ok: false; reason: "daily" | "busy" } {
      const currentDay = Math.floor(now() / 86400000);
      if (currentDay !== day) { day = currentDay; calls = 0; }
      if (calls >= opts.dailyCalls) return { ok: false, reason: "daily" };
      if (concurrent >= opts.maxConcurrent) return { ok: false, reason: "busy" };
      calls++;
      concurrent++;
      let released = false;
      return { ok: true, release() { if (!released) { released = true; concurrent--; } } };
    },
  };
}
