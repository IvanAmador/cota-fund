import { expect, it, vi } from "vitest";
import { createProposalStore } from "./proposal-store";
import { createConfirmFlow } from "./proposal-flow";
import { proposalKey } from "./proposal-machine";
import type { TransferIntent } from "@/agent/guards/intent";
it("finaliza o link do hash quando o aceite é recusado", () => {
  const store = createProposalStore();
  store.dispatch("aceite", { type: "SIMULATE", key: "k" });
  store.dispatch("aceite", { type: "SIMULATE_OK", key: "k", at: 1 });
  store.acquire("aceite"); store.consume("aceite", "k", 1);
  store.dispatch("aceite", { type: "HASH", hash: "0x12" }, "Aceitar oferta");
  store.dispatch("aceite", { type: "REFUSED", message: "Recusada por carência." });
  expect(store.get("aceite").state).toMatchObject({ phase: "failed", hash: "0x12", message: "Recusada por carência." });
  expect(store.get("aceite").entries[0]).toMatchObject({ hash: "0x12", status: "reverted" });
});
it("registra rótulo opcional para o hash de um passo", () => {
  const store = createProposalStore();
  for (const id of ["mercado", "transferencia"]) {
    store.dispatch(id, { type: "SIMULATE", key: "k" });
    store.dispatch(id, { type: "SIMULATE_OK", key: "k", at: 1 });
    store.acquire(id); store.consume(id, "k", 1);
  }
  store.dispatch("mercado", { type: "HASH", hash: "0x12" }, "Autorizar cotas");
  store.dispatch("transferencia", { type: "HASH", hash: "0x34" });
  expect(store.get("mercado").entries[0].label).toBe("Autorizar cotas");
  expect(store.get("transferencia").entries[0].label).toBe("Transferir cotas");
});
it("expira registros não enviados e seus passos, preservando envios", () => {
  const store = createProposalStore();
  for (const id of ["p", "p:passo", "p:enviando", "p:pendente", "outro"]) {
    store.dispatch(id, { type: "SIMULATE", key: "k" });
    if (id !== "p:passo") store.dispatch(id, { type: "SIMULATE_OK", key: "k", at: 1 });
  }
  for (const id of ["p:enviando", "p:pendente"]) { store.acquire(id); store.consume(id, "k", 1); }
  store.dispatch("p:pendente", { type: "HASH", hash: "0x12" });
  const sending = store.get("p:enviando"); const pending = store.get("p:pendente");
  store.expireAll(["p", "desconhecido"], "Conversa limpa.");
  for (const id of ["p", "p:passo"]) expect(store.get(id).state).toMatchObject({ phase: "stale", message: "Conversa limpa." });
  expect(store.get("p:enviando")).toBe(sending);
  expect(store.get("p:pendente")).toBe(pending);
  expect(store.get("outro").state.phase).toBe("ready");
});
it("mantém proposta consumida ao reler e impede outra confirmação", async () => {
  const intent: TransferIntent = { kind: "transfer", fundIndex: 0, from: "0x0000000000000000000000000000000000000001", to: "0x0000000000000000000000000000000000000002", quantity: 1n, chainId: 1 };
  const key = proposalKey(intent, intent.from);
  const store = createProposalStore(); const id = "mensagem:chamada";
  store.dispatch(id, { type: "SIMULATE", key });
  store.dispatch(id, { type: "SIMULATE_OK", key, at: 1 });
  expect(store.acquire(id)).toBe(true);
  expect(store.consume(id, key, 1)).toBe(true);
  store.dispatch(id, { type: "HASH", hash: "0x12" });
  store.release(id);
  store.dispatch(id, { type: "CONTEXT", key: "outra" });
  store.dispatch(id, { type: "SIMULATE", key });
  expect(store.get(id)).toMatchObject({ consumed: true, state: { phase: "pending", hash: "0x12" } });
  expect(store.acquire(id)).toBe(false);
  const send = vi.fn(async () => {});
  const flow = createConfirmFlow({ currentKey: () => key, revalidate: async () => ({ ok: true }), simulate: async () => ({ ok: true }), send, now: () => 1 });
  expect((await flow.confirm(intent, store.get(id).state)).phase).toBe("pending");
  expect(send).not.toHaveBeenCalled();
});
