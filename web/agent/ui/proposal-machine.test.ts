import { describe, expect, it } from "vitest";
import { canConfirm, reduceProposal } from "./proposal-machine";
describe("máquina de proposta", () => {
  it("dispensa aprovação apenas antes do envio", () => {
    const ready = { phase: "ready" as const, key: "a", readyAt: 1 };
    expect(reduceProposal(ready, { type: "SKIP", message: "Dispensada" })).toEqual({ phase: "success", key: "a", readyAt: 1, message: "Dispensada" });
    const pending = { phase: "pending" as const, sent: true, hash: "0x12" as const };
    expect(reduceProposal(pending, { type: "SKIP", message: "Dispensada" })).toEqual(pending);
  });
  it("registra recusa somente durante envio ou espera", () => {
    const pending = { phase: "pending" as const, sent: true, hash: "0x12" as const };
    expect(reduceProposal(pending, { type: "REFUSED", message: "Recusada" })).toMatchObject({ phase: "failed", sent: true, hash: "0x12", message: "Recusada" });
    for (const state of [{ phase: "ready" as const }, { phase: "success" as const }]) expect(reduceProposal(state, { type: "REFUSED", message: "Recusada" })).toEqual(state);
  });
  it("preserva estados consumidos perante eventos de contexto, simulação e erro", () => {
    const ready = { phase: "ready" as const, key: "a", readyAt: 1 };
    const sending = reduceProposal(ready, { type: "CONFIRM", key: "a", at: 1 });
    expect(reduceProposal(sending, { type: "CONTEXT", key: "b" })).toEqual(sending);
    expect(reduceProposal(sending, { type: "SIMULATE", key: "a" })).toEqual(sending);
    const pending = reduceProposal(sending, { type: "HASH", hash: "0x12" });
    expect(reduceProposal(pending, { type: "CONTEXT", key: "b" })).toEqual(pending);
    expect(reduceProposal(pending, { type: "ERROR", message: "erro" })).toEqual(pending);
    for (const status of ["success", "reverted"] as const) {
      const final = reduceProposal(pending, { type: "RESULT", status });
      expect(reduceProposal(final, { type: "ERROR", message: "erro" })).toEqual(final);
      expect(reduceProposal(final, { type: "SIMULATE", key: "a" })).toEqual(final);
    }
    const failed = reduceProposal(sending, { type: "ERROR", message: "erro" });
    expect(reduceProposal(failed, { type: "SIMULATE", key: "a" })).toEqual(failed);
  });
  it("valida chave, prazo e impede confirmação duplicada", () => {
    const sim = reduceProposal({ phase: "idle" }, { type: "SIMULATE", key: "a" });
    expect(sim.phase).toBe("simulating");
    expect(reduceProposal(sim, { type: "SIMULATE_OK", key: "b", at: 10 })).toEqual(sim);
    const ready = reduceProposal(sim, { type: "SIMULATE_OK", key: "a", at: 10 });
    expect(canConfirm(ready, "a", 60009)).toBe(true);
    expect(canConfirm(ready, "a", 60010)).toBe(true);
    expect(canConfirm(ready, "a", 60011)).toBe(false);
    expect(reduceProposal(ready, { type: "CONTEXT", key: "b" }).phase).toBe("stale");
    const sending = reduceProposal(ready, { type: "CONFIRM", key: "a", at: 10 });
    expect(sending.phase).toBe("sending");
    expect(reduceProposal(sending, { type: "CONFIRM", key: "a", at: 10 })).toEqual(sending);
    const pending = reduceProposal(sending, { type: "HASH", hash: "0x12" });
    expect(reduceProposal(pending, { type: "CONFIRM", key: "a", at: 10 })).toEqual(pending);
    expect(reduceProposal(pending, { type: "RESULT", status: "success" }).phase).toBe("success");
    expect(reduceProposal(pending, { type: "RESULT", status: "reverted" }).phase).toBe("reverted");
    expect(reduceProposal(ready, { type: "ERROR", message: "erro" }).phase).toBe("failed");
  });
});
