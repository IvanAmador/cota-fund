// Rode com: node --test scripts/refill-loop.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { claimPaced } from "./refill-loop.mjs";

function harness(script) {
  const waits = [];
  let calls = 0;
  const claim = async () => {
    const outcome = script[calls] ?? "ok";
    calls += 1;
    if (outcome !== "ok") throw new Error(outcome);
  };
  const run = (count) => claimPaced({ count, claim, sleep: async (ms) => { waits.push(ms); }, log: () => {}, pauseMs: 3, retryMs: 60, maxRefusals: 3 });
  return { run, waits, calls: () => calls };
}

const LIMIT = "rate limit exceeded for operation: RequestEvmFaucet";

test("pede um de cada vez, com pausa entre eles", async () => {
  const h = harness([]);
  assert.equal(await h.run(3), 3);
  assert.deepEqual(h.waits, [3, 3]);
});

test("espera e tenta de novo quando o faucet limita o ritmo", async () => {
  const h = harness(["ok", LIMIT, "ok"]);
  assert.equal(await h.run(2), 2);
  assert.deepEqual(h.waits, [3, 60]);
  assert.equal(h.calls(), 3);
});

test("desiste depois de recusas seguidas", async () => {
  const h = harness([LIMIT, LIMIT, LIMIT]);
  assert.equal(await h.run(5), 0);
  assert.equal(h.calls(), 3);
});

test("não insiste em erro que não é limite de ritmo", async () => {
  const h = harness(["Unauthorized"]);
  assert.equal(await h.run(5), 0);
  assert.equal(h.calls(), 1);
});
