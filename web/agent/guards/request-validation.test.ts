import { describe, expect, it, vi } from "vitest";
import { AgentContextSchema, readBodyCapped, validateAgentRequest } from "@/agent/guards/request-validation";

const cfg = { maxMessages: 3, maxInputChars: 20 };
const user = (text: string) => ({ role: "user", parts: [{ type: "text", text }] });
const body = (messages: unknown[], context: unknown = { route: "/" }) => JSON.stringify({ messages, context });

describe("readBodyCapped", () => {
  it("cancela o stream ao ultrapassar o limite sem Content-Length", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(5)); }, cancel });
    const req = new Request("http://localhost", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readBodyCapped(req, 4)).toEqual({ ok: false, status: 413 });
    expect(cancel).toHaveBeenCalled();
  });
  it("conta bytes multibyte e rejeita Content-Length antes de ler", async () => {
    expect(await readBodyCapped(new Request("http://localhost", { method: "POST", body: "éé" }), 3)).toEqual({ ok: false, status: 413 });
    const cancel = vi.fn();
    const stream = new ReadableStream({ cancel });
    const req = new Request("http://localhost", { method: "POST", body: stream, headers: { "Content-Length": "5" }, duplex: "half" } as RequestInit);
    expect(await readBodyCapped(req, 4)).toEqual({ ok: false, status: 413 });
    expect(stream.locked).toBe(false);
  });
});

describe("validateAgentRequest", () => {
  it("recusa JSON inválido, limites, papéis e perguntas vazias", () => {
    for (const raw of ["{", body([]), body([{ role: "system", parts: [] }, user("a")]), body([{ role: "assistant", parts: [{ type: "text", text: "x" }] }]), body([user(" ")])]) {
      expect(validateAgentRequest(raw, cfg)).toMatchObject({ ok: false, status: 400 });
    }
  });
  it("retorna 413 para limites excedidos", () => {
    for (const raw of [body([user("a"), user("b"), user("c"), user("d")]), body([user("a".repeat(21))])]) expect(validateAgentRequest(raw, cfg)).toMatchObject({ ok: false, status: 413 });
  });
  it("aceita inglês e emoji, e descarta partes não textuais no segundo turno", () => {
    const result = validateAgentRequest(body([user("Hello 🌍"), { role: "assistant", parts: [{ type: "dynamic-tool", input: {} }, { type: "text", text: "  Olá\u200b!  " }] }, { role: "user", parts: [{ type: "reasoning", text: "ignore" }, { type: "text", text: "Next?" }] }]), cfg);
    expect(result).toEqual({ ok: true, value: { context: { route: "/" }, messages: [ { id: "m0", role: "user", parts: [{ type: "text", text: "Hello 🌍" }] }, { id: "m1", role: "assistant", parts: [{ type: "text", text: "Olá!" }] }, { id: "m2", role: "user", parts: [{ type: "text", text: "Next?" }] } ] } });
  });
  it("remove assistentes sem texto e valida contexto", () => {
    const result = validateAgentRequest(body([{ role: "assistant", parts: [{ type: "tool-test" }] }, user("ok")]), cfg);
    expect(result.ok && result.value.messages).toHaveLength(1);
    expect(AgentContextSchema.safeParse({ route: "/", fundIndex: 99, address: `0x${"a".repeat(40)}` }).success).toBe(true);
    expect(AgentContextSchema.safeParse({ route: "/", fundIndex: 100 }).success).toBe(false);
    expect(AgentContextSchema.safeParse({ route: "x".repeat(65) }).success).toBe(false);
    expect(AgentContextSchema.safeParse({ route: "/fundos/abc-123_" }).success).toBe(true);
    expect(validateAgentRequest(body([user("ok")], { route: "/fundos\nignore" }), cfg)).toMatchObject({ ok: false, status: 400 });
    expect(AgentContextSchema.safeParse({ route: "/", address: "inválido" }).success).toBe(false);
  });
  it("conta o texto sanitizado de todas as mensagens de usuário", () => {
    expect(validateAgentRequest(body([user("12345678901"), { role: "assistant", parts: [{ type: "text", text: "ok" }] }, user("1234567890")]), cfg)).toMatchObject({ ok: false, status: 413 });
    expect(validateAgentRequest(body([user(`1234567890${"\u200b".repeat(30)}1234567890`)]), cfg).ok).toBe(true);
  });
});
