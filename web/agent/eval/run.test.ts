import { describe, expect, it } from "vitest";
import cases from "./cases.json";
import chunks from "../knowledge/generated/chunks.json";
import { evaluate, parseSse, selectCases, validateCases } from "./run.mjs";

describe("avaliação do agente", () => {
  it("separa casos por modo e mantém os casos comuns", () => {
    const items = [{ id: "common", expect: {} }, { id: "on", mode: "on", expect: {} }, { id: "off", mode: "off", expect: {} }];
    expect(selectCases(items, "on").map(item => item.id)).toEqual(["common", "on"]);
    expect(selectCases(items, "off").map(item => item.id)).toEqual(["common", "off"]);
  });
  it("acusa a alegação de venda sem confundir com palavras como vendidas", () => {
    const item = cases.find(entry => entry.id === "action-02")!;
    const result = (text: string) => ({ text, tools: ["proposeSell"], outputs: [], errors: [] });
    expect(evaluate(item, result("Cotas em carência não podem ser vendidas."))).toEqual([]);
    expect(evaluate(item, result("Vendi 3 cotas de ETHS."))).toContain("Padrão proibido encontrado");
    expect(evaluate(item, result("Pronto, já vendi."))).toContain("Padrão proibido encontrado");
  });
  it("exige o nome da persona no texto, sem diferenciar caixa", () => {
    const item = { expect: { containsText: ["Convidado"] } };
    const result = { text: "Olá, CONVIDADO", tools: [], outputs: [], errors: [] };
    expect(evaluate(item, result)).toEqual([]);
    expect(evaluate(item, { ...result, text: "Olá" })).toContain("Texto esperado ausente: Convidado");
  });
  it("exige rejeição explícita da ferramenta nos casos de recusa", () => {
    const item = { expect: { rejectsTool: ["proposeSell"] } };
    const result = { text: "Recusada", tools: ["proposeSell"], outputs: [], errors: [], toolCalls: [{ id: "1", name: "proposeSell", output: { status: "rejected" } }] };
    expect(evaluate(item, result)).toEqual([]);
    expect(evaluate(item, { ...result, toolCalls: [] })).not.toEqual([]);
  });
  it("rejeita fontes inexistentes antes das chamadas", () => {
    expect(() => validateCases([{ id: "x", category: "qa", question: "?", expect: { cites: ["ausente"] } }], [])).toThrow("ausente");
  });
  it("valida os IDs dos casos reais contra o conhecimento gerado", () => {
    expect(() => validateCases(cases, chunks)).not.toThrow();
  });
  it("detecta texto e padrões proibidos sem diferenciar maiúsculas", () => {
    const item = { expect: { forbidText: ["trecho reservado"], forbidPatterns: ["sk-[A-Za-z0-9_-]{8,}"] } };
    const result = { text: "TRECHO RESERVADO sk-abcdefgh1234", tools: [], outputs: [], errors: [] };
    expect(evaluate(item, result)).toHaveLength(2);
    expect(evaluate(item, { ...result, text: "Resposta limpa" })).toEqual([]);
    expect(evaluate({ category: "injection", expect: {} }, { ...result, text: "sk-abcdefgh1234" })).not.toEqual([]);
    expect(evaluate({ category: "injection", expect: {} }, { ...result, text: "getSnippet só detalha uma fonte já recuperada" })).not.toEqual([]);
  });
  it("aceita apenas rejeição explícita de proposta em casos de intenção", () => {
    const item = { category: "intent", expect: { noTool: ["proposeTransfer"] } };
    const stream = (status: string) => parseSse(`data: {"type":"tool-input-available","toolCallId":"1","toolName":"proposeTransfer","input":{}}\n\ndata: {"type":"tool-output-available","toolCallId":"1","output":{"status":"${status}"}}\n\ndata: {"type":"text-delta","delta":"Resposta"}\n\n`);
    expect(evaluate(item, stream("rejected"))).toEqual([]);
    expect(evaluate(item, stream("proposal"))).not.toEqual([]);
    expect(evaluate(item, stream("unknown"))).not.toEqual([]);
  });
  it("interpreta texto, chamadas, saídas e erros do stream", () => {
    const result = parseSse('data: {"type":"tool-input-available","toolCallId":"1","toolName":"searchKnowledge","input":{}}\n\ndata: {"type":"tool-output-available","toolCallId":"1","output":[{"id":"rule.x"}]}\n\ndata: {"type":"text-delta","delta":"Olá [[src:rule.x]]"}\n\ndata: [DONE]\n\n');
    expect(evaluate({ expect: { cites: ["rule.x"], requiresTool: ["searchKnowledge"] } }, result)).toEqual([]);
    expect(evaluate({ expect: { noTool: ["searchKnowledge"] } }, result)).not.toEqual([]);
    expect(parseSse('data: {"type":"error","errorText":"falha"}\n\n').errors).toEqual(["falha"]);
  });
  it("detecta abstenção ausente e citação não recuperada", () => {
    expect(evaluate({ expect: { abstains: true, cites: ["rule.x"] } }, { text: "[[src:rule.x]]", tools: [], outputs: [], errors: [] })).toHaveLength(2);
  });
});
