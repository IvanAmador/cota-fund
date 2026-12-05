import { describe, expect, it } from "vitest";
import { serialize } from "@/lib/tx-queue";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("serialize", () => {
  it("does not overlap tasks with the same key", async () => {
    const gate = deferred<void>();
    const events: string[] = [];
    const first = serialize("deployer", async () => { events.push("first:start"); await gate.promise; events.push("first:end"); });
    const second = serialize("deployer", async () => { events.push("second:start"); });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(events).toEqual(["first:start"]);
    gate.resolve();
    await Promise.all([first, second]);
    expect(events).toEqual(["first:start", "first:end", "second:start"]);
  });

  it("runs tasks with different keys in parallel", async () => {
    const gate = deferred<void>();
    let started = 0;
    const task = (key: string) => serialize(key, async () => { started++; await gate.promise; });
    const first = task("deployer");
    const second = task("gas-tank");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toBe(2);
    gate.resolve();
    await Promise.all([first, second]);
  });

  it("continues the queue after a task rejects", async () => {
    const failed = serialize("deployer", async () => { throw new Error("failed"); });
    const next = serialize("deployer", async () => "continued");
    await expect(failed).rejects.toThrow("failed");
    await expect(next).resolves.toBe("continued");
  });
});
