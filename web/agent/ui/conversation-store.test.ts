import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { createConversationStore } from "./conversation-store";

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

const message = (text: string): UIMessage => ({ id: text, role: "user", parts: [{ type: "text", text }] });

describe("armazenamento de conversas", () => {
  it("separa endereços, normaliza caixa e limpa somente a conversa indicada", () => {
    const storage = fakeStorage();
    const store = createConversationStore(storage);
    store.set("0xAb", [message("primeira")]);
    store.set("0xCd", [message("segunda")]);
    expect(createConversationStore(storage).get("0xaB")).toEqual([message("primeira")]);
    expect(store.get("0xcd")).toEqual([message("segunda")]);
    store.clear("0xAB");
    expect(store.get("0xab")).toEqual([]);
    expect(store.get("0xcd")).toEqual([message("segunda")]);
  });

  it("conserva texto e resultados de tools, descartando partes incompletas", () => {
    const store = createConversationStore(fakeStorage());
    const streaming: UIMessage = { id: "stream", role: "assistant", parts: [{ type: "tool-busca", toolCallId: "1", state: "input-streaming" }] };
    const completed: UIMessage = { id: "done", role: "assistant", parts: [
      { type: "text", text: "Olá" },
      { type: "tool-busca", toolCallId: "2", state: "output-available", input: {}, output: "ok" },
      { type: "tool-busca", toolCallId: "3", state: "output-error", input: {}, errorText: "Erro" },
      { type: "tool-busca", toolCallId: "4", state: "input-streaming" },
    ] };
    store.set("a", [streaming, completed]);
    expect(store.get("a")).toEqual([{ ...completed, parts: completed.parts.slice(0, 3) }]);
  });

  it("retorna vazio para JSON corrompido e formato inesperado", () => {
    const storage = fakeStorage();
    const store = createConversationStore(storage);
    storage.setItem("d9-agent-chats", "{");
    expect(store.get("a")).toEqual([]);
    storage.setItem("d9-agent-chats", JSON.stringify({ a: "não é array" }));
    expect(store.get("a")).toEqual([]);
    storage.setItem("d9-agent-chats", JSON.stringify([{ address: "a", messages: [null] }]));
    expect(store.get("a")).toEqual([]);
  });

  it("remove a conversa menos recentemente escrita ao exceder o limite", () => {
    const storage = fakeStorage();
    const store = createConversationStore(storage, { maxBytes: 150 });
    store.set("a", [message("primeira")]);
    store.set("b", [message("segunda")]);
    expect(store.get("a")).toEqual([]);
    expect(store.get("b")).toEqual([message("segunda")]);
  });

  it("não propaga falhas do storage e funciona em memória quando nulo", () => {
    const broken = { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); }, removeItem: () => { throw new Error(); } };
    const store = createConversationStore(broken);
    expect(() => store.set("a", [message("teste")])).not.toThrow();
    expect(store.get("a")).toEqual([]);
    expect(() => store.clear("a")).not.toThrow();
    const memory = createConversationStore(null);
    memory.set("a", [message("teste")]);
    expect(memory.get("a")).toEqual([message("teste")]);
    memory.clear("a");
    expect(memory.get("a")).toEqual([]);
  });
});

it("preserva retrato e campos em reais no histórico restaurado", () => {
  const storage = fakeStorage();
  const output = { usdBalance: "1000000", usdBalanceBrl: "R$ 5,00", funds: [], asOf: 1, cambio: { taxaE6: "5000000", fonteTs: 1796250607, estado: "atual" } };
  const messages: UIMessage[] = [{ id: "1", role: "assistant", parts: [{ type: "tool-getWalletSummary", toolCallId: "2", state: "output-available", input: {}, output }] }];
  createConversationStore(storage).set("a", messages);
  expect(createConversationStore(storage).get("a")).toEqual(messages);
});
