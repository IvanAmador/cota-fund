import { describe, expect, it, vi } from "vitest";
import { createConfirmFlow } from "./proposal-flow";
import { proposalKey } from "./proposal-machine";
import type { MarketIntent, TransferIntent } from "@/agent/guards/intent";
import type { FlowDeps } from "./proposal-flow";
const i: TransferIntent = { kind: "transfer", fundIndex: 0, from: "0x0000000000000000000000000000000000000001", to: "0x0000000000000000000000000000000000000002", quantity: 1n, chainId: 1 };
const key = proposalKey(i, i.from);
describe("confirmação", () => {
  it("aceita intenção de mercado, bloqueia clique duplo e detecta troca de chave", async () => {
    const market: MarketIntent = { kind: "market", op: "cancel", chainId: 1, fundIndex: 0, from: i.from, steps: [], summary: { symbol: "F", navUsd6: "1" }, plannedAt: 1 };
    let current = "mercado";
    const send = vi.fn(async () => {});
    const flow = createConfirmFlow<MarketIntent>({ currentKey: () => current, revalidate: async () => ({ ok: true }), simulate: async () => ({ ok: true }), send, now: () => 1 }, () => "mercado");
    const ready = { phase: "ready" as const, key: "mercado", readyAt: 1 };
    await Promise.all([flow.confirm(market, ready), flow.confirm(market, ready)]);
    expect(send).toHaveBeenCalledTimes(1);
    current = "outra";
    expect((await flow.confirm(market, ready)).phase).toBe("stale");
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("bloqueia estados inválidos, prazo e troca de conta após cada leitura", async () => {
    for (const changedAt of [0, 1, 2, 3]) {
      let calls = 0;
      const send = vi.fn(async () => {});
      const flow = createConfirmFlow({ currentKey: () => ++calls > changedAt && changedAt > 0 ? "outra" : key, revalidate: async () => ({ ok: true }), simulate: async () => ({ ok: true }), send, now: () => 60001 });
      await flow.confirm(i, { phase: changedAt === 0 ? "idle" : "ready", key, readyAt: changedAt === 3 ? 0 : 60001 });
      expect(send).not.toHaveBeenCalled();
    }
  });
  it("impede duplo clique e não aceita force", async () => {
    const send = vi.fn<FlowDeps["send"]>(async () => {});
    const flow = createConfirmFlow({ currentKey: () => key, revalidate: async () => ({ ok: true }), simulate: async () => ({ ok: true }), send, now: () => 1 });
    await Promise.all([flow.confirm(i, { phase: "ready", key, readyAt: 1 }), flow.confirm(i, { phase: "ready", key, readyAt: 1 })]);
    expect(send).toHaveBeenCalledTimes(1); expect(send.mock.calls[0]).toHaveLength(2);
  });
  it.each(["revalidate", "simulate"] as const)("falha em %s impede envio", async stage => {
    const send = vi.fn(async () => {}); const fail = async () => ({ ok: false as const, message: "falhou" });
    const flow = createConfirmFlow({ currentKey: () => key, revalidate: stage === "revalidate" ? fail : async () => ({ ok: true }), simulate: stage === "simulate" ? fail : async () => ({ ok: true }), send, now: () => 1 });
    expect(await flow.confirm(i, { phase: "ready", key, readyAt: 1 })).toMatchObject({ phase: "failed", message: "falhou" }); expect(send).not.toHaveBeenCalled();
  });
  it("detecta troca de chave imediatamente antes do envio", async () => {
    let calls = 0; const send = vi.fn(async () => {});
    const flow = createConfirmFlow({ currentKey: () => ++calls === 4 ? "outra" : key, revalidate: async () => ({ ok: true }), simulate: async () => ({ ok: true }), send, now: () => 1 });
    expect((await flow.confirm(i, { phase: "ready", key, readyAt: 1 })).phase).toBe("stale"); expect(send).not.toHaveBeenCalled();
  });
  it("detecta expiração durante a simulação", async () => {
    let now = 1; const send = vi.fn(async () => {});
    const flow = createConfirmFlow({ currentKey: () => key, revalidate: async () => ({ ok: true }), simulate: async () => { now = 60002; return { ok: true }; }, send, now: () => now });
    expect(await flow.confirm(i, { phase: "ready", key, readyAt: 1 })).toMatchObject({ phase: "stale", message: "Proposta expirada, peça de novo." }); expect(send).not.toHaveBeenCalled();
  });
  it("preserva o hash quando a espera do recibo falha", async () => {
    const send: FlowDeps["send"] = async (_, observe) => { observe("0x12", "pending"); throw Error(); };
    const flow = createConfirmFlow({ currentKey: () => key, revalidate: async () => ({ ok: true }), simulate: async () => ({ ok: true }), send, now: () => 1 });
    const result = await flow.confirm(i, { phase: "ready", key, readyAt: 1 });
    expect(result).toMatchObject({ phase: "pending", sent: true, hash: "0x12" });
    expect((await flow.confirm(i, result)).phase).toBe("pending");
  });
});
