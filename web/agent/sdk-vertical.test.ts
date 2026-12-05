// DefaultChatTransport envia { ...body, id, messages, trigger, messageId } por padrão.
// convertToModelMessages é assíncrona. HTTP não-2xx vira APICallError com o
// corpo JSON como texto em message/responseBody; erro no stream vira Error com
// errorText no estado error/onError do useChat (o servidor pode mascará-lo).
import { describe, expect, it, vi } from "vitest";
import { convertToModelMessages, readUIMessageStream, stepCountIs, streamText, tool, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { z } from "zod";
import { buildSystemPrompt } from "./prompts/system";
import { createAgentTools } from "./tools";
import { testReadDeps } from "./tools/read/test-deps";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
function stream(parts: LanguageModelV4StreamPart[]) {
  return new ReadableStream<LanguageModelV4StreamPart>({ start(controller) { parts.forEach(part => controller.enqueue(part)); controller.close(); } });
}
const finish = (reason: "stop" | "tool-calls"): LanguageModelV4StreamPart => ({ type: "finish", finishReason: { unified: reason, raw: undefined }, usage });
const text = (value: string): LanguageModelV4StreamPart[] => [
  { type: "text-start", id: "text" }, { type: "text-delta", id: "text", delta: value }, { type: "text-end", id: "text" }, finish("stop"),
];

describe("integração offline do AI SDK", () => {
  it("envia o limite de mercado e trata chamada de tool inexistente", async () => {
    const model = new MockLanguageModelV4({ doStream: { stream: stream([
      { type: "tool-call", toolCallId: "call-invalid", toolName: "createSell", input: '{}' }, finish("tool-calls"),
    ]) } });
    const deps = testReadDeps();
    const ctx = { route: "/" };
    const tools = createAgentTools(deps, ctx);
    const result = streamText({ model, system: buildSystemPrompt(ctx), prompt: "Crie uma oferta", tools });
    const parts = [];
    for await (const part of result.fullStream) parts.push(part);
    const system = model.doStreamCalls[0].prompt.find(message => message.role === "system");
    expect(system?.content).toContain("listOffers");
    expect(system?.content).toContain("analyzeOffer");
    expect(system?.content).toContain("ainda não crio nem aceito ofertas");
    expect(parts.some(part => part.type === "tool-error" && part.toolName === "createSell")).toBe(true);
    expect(Object.values(deps).every(fn => !vi.isMockFunction(fn) || fn.mock.calls.length === 0)).toBe(true);
  });
  it("executa uma tool e reenvia o histórico no segundo turno", async () => {
    const model = new MockLanguageModelV4({ doStream: [
      { stream: stream([{ type: "tool-call", toolCallId: "call-1", toolName: "consulta", input: '{}' }, finish("tool-calls")]) },
      { stream: stream(text("Resposta inicial")) },
      { stream: stream(text("Resposta seguinte")) },
    ] });
    const tools = { consulta: tool({ inputSchema: z.object({}), execute: async () => "resultado" }) };
    const first: UIMessage = { id: "u1", role: "user", parts: [{ type: "text", text: "Primeira pergunta" }] };
    const result = streamText({ model, messages: await convertToModelMessages([first]), tools, stopWhen: stepCountIs(2) });
    let assistant: UIMessage | undefined;
    for await (const message of readUIMessageStream({ stream: result.toUIMessageStream() })) assistant = message;
    expect(assistant?.parts.some(part => part.type === "tool-consulta" && part.state === "output-available")).toBe(true);
    const second: UIMessage = { id: "u2", role: "user", parts: [{ type: "text", text: "Outra pergunta" }] };
    const history = await convertToModelMessages([first, assistant!, second], { tools });
    const next = streamText({ model, messages: history, tools });
    expect(await next.text).toBe("Resposta seguinte");
    expect(model.doStreamCalls).toHaveLength(3);
    expect(model.doStreamCalls[2].prompt.some(message => message.role === "tool")).toBe(true);
  });

  it("propaga o sinal de aborto ao modelo", async () => {
    const abort = new AbortController();
    let signal: AbortSignal | undefined;
    const model = new MockLanguageModelV4({ doStream: async options => {
      signal = options.abortSignal;
      return { stream: new ReadableStream({ start(controller) {
        options.abortSignal?.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")));
      } }) };
    } });
    const result = streamText({ model, prompt: "Teste", abortSignal: abort.signal });
    const consume = result.consumeStream();
    await viWaitForSignal(() => signal !== undefined);
    abort.abort();
    await consume;
    expect(signal?.aborted).toBe(true);
  });

  it("propaga erro ocorrido durante o stream como parte de erro", async () => {
    const model = new MockLanguageModelV4({ doStream: { stream: stream([{ type: "error", error: new Error("falha simulada") }]) } });
    const result = streamText({ model, prompt: "Teste" });
    const parts = [];
    for await (const part of result.fullStream) parts.push(part);
    expect(parts.some(part => part.type === "error")).toBe(true);
  });
});

async function viWaitForSignal(ready: () => boolean) {
  for (let i = 0; i < 100 && !ready(); i++) await new Promise(resolve => setTimeout(resolve, 1));
  expect(ready()).toBe(true);
}
