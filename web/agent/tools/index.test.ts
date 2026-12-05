import { expect, it } from "vitest";
import { asSchema, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { createAgentTools } from "./index";
import { testReadDeps } from "./read/test-deps";
it("registra compra apenas com o interruptor e usa o schema da venda", async () => {
  expect("proposeBuy" in createAgentTools(testReadDeps(), { route: "/" })).toBe(false);
  const tools = createAgentTools(testReadDeps(), { route: "/" }, { marketActions: true });
  expect(tools.proposeBuy).toBeDefined();
  const validate = asSchema(tools.proposeBuy!.inputSchema).validate!;
  expect((await validate({ fundIndex: 0, quantity: "1", price: "mercado" })).success).toBe(true);
  expect((await validate({ fundIndex: 0, quantity: "1", price: "mercado", extra: true })).success).toBe(false);
});
it("registra onze ferramentas, incluindo proposta e consultas de mercado", () => {
  const tools = createAgentTools(testReadDeps(), { route: "/" });
  expect(Object.keys(tools)).toHaveLength(11);
  expect(tools.proposeTransfer).toBeDefined();
  expect(tools.listOffers).toBeDefined();
  expect(tools.analyzeOffer).toBeDefined();
});

it("registra propostas de mercado apenas com o interruptor ligado", async () => {
  for (const opts of [undefined, { marketActions: false }]) {
    const tools = createAgentTools(testReadDeps(), { route: "/" }, opts);
    expect(Object.keys(tools)).toHaveLength(11);
    for (const name of ["proposeSell", "proposeBuy", "proposeCancel", "proposeAccept"]) expect(name in tools).toBe(false);
  }
  const tools = createAgentTools(testReadDeps(), { route: "/" }, { marketActions: true });
  expect(Object.keys(tools)).toHaveLength(15);
  expect(tools.proposeSell).toBeDefined();
  expect(tools.proposeCancel).toBeDefined();
  expect(tools.proposeAccept).toBeDefined();
  const accept = asSchema(tools.proposeAccept!.inputSchema).validate!;
  expect((await accept({ fundIndex: 0, id: "1" })).success).toBe(true);
  expect((await accept({ fundIndex: 0, id: "0" })).success).toBe(false);
  for (const id of ["01", "-1", "1.5", "1e3", "1234567890123456789"]) {
    expect((await accept({ fundIndex: 0, id })).success).toBe(false);
  }
  expect((await accept({ fundIndex: 0, id: "1", extra: true })).success).toBe(false);
  const sell = asSchema(tools.proposeSell!.inputSchema).validate!;
  const cancel = asSchema(tools.proposeCancel!.inputSchema).validate!;
  expect((await sell({ fundIndex: 0, quantity: "1", price: "mercado" })).success).toBe(true);
  expect((await sell({ fundIndex: 0, quantity: "1", price: { deviationBps: -200 }, validity: "7d" })).success).toBe(true);
  for (const value of [{ fundIndex: 0, quantity: "1", price: "mercado", extra: true }, { fundIndex: 0, quantity: "1", price: { deviationBps: 1, extra: true } }, { fundIndex: 0, quantity: "1", price: { deviationBps: 1.5 } }, { fundIndex: 0, quantity: 1, price: "mercado" }, { fundIndex: 0, quantity: "1", price: "mercado", validity: "2h" }]) expect((await sell(value)).success).toBe(false);
  expect((await cancel({ fundIndex: 0, id: "1" })).success).toBe(true);
  for (const value of [{ fundIndex: 0, id: "0" }, { fundIndex: 0, id: "1", extra: true }]) expect((await cancel(value)).success).toBe(false);
});

it("registra listFunds nos dois modos com entrada vazia estrita", async () => {
  for (const marketActions of [false, true]) {
    const tools = createAgentTools(testReadDeps(), { route: "/" }, { marketActions });
    expect(tools.listFunds).toBeDefined();
    const validate = asSchema(tools.listFunds.inputSchema).validate!;
    expect((await validate({})).success).toBe(true);
    expect((await validate({ extra: true })).success).toBe(false);
  }
});

it("transforma chamada direta inexistente de createSell em erro da tool", async () => {
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
  const parts: LanguageModelV4StreamPart[] = [{ type: "tool-call", toolCallId: "invalid", toolName: "createSell", input: "{}" }, { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }];
  const model = new MockLanguageModelV4({ doStream: { stream: new ReadableStream({ start(controller) { parts.forEach(part => controller.enqueue(part)); controller.close(); } }) } });
  const result = streamText({ model, prompt: "Crie uma oferta", tools: createAgentTools(testReadDeps(), { route: "/" }, { marketActions: true }) });
  const output = [];
  for await (const part of result.fullStream) output.push(part);
  expect(output.some(part => part.type === "tool-error" && part.toolName === "createSell")).toBe(true);
});

it("valida estritamente os parâmetros de mercado", async () => {
  const tools = createAgentTools(testReadDeps(), { route: "/" });
  const list = asSchema(tools.listOffers.inputSchema).validate!;
  const analyze = asSchema(tools.analyzeOffer.inputSchema).validate!;
  expect((await list({ fundIndex: 0, side: "venda" })).success).toBe(true);
  expect((await list({ fundIndex: 0, extra: true })).success).toBe(false);
  expect((await analyze({ fundIndex: 0, id: "1" })).success).toBe(true);
  expect((await analyze({ fundIndex: 0, id: "-1" })).success).toBe(false);
  expect((await analyze({ fundIndex: 0, id: "1", extra: true })).success).toBe(false);
});
