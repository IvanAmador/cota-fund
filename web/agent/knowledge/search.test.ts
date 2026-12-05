import { describe, expect, it } from "vitest";
import { getChunk, searchChunks } from "./search";
import { knowledgeChunks, type Chunk } from "./chunks";
import cases from "../eval/cases.json";

const chunks: Chunk[] = ["b", "a"].map(id => ({ id, kind: "function", contract: "LockupModule", name: id, file: "x.sol", startLine: 1, endLine: 1, sourceSha: "x", text: "carência" }));
describe("searchChunks", () => {
  it("preserva terminações is, us e ss ao singularizar", () => {
    const sample = [{ ...chunks[0], contract: "Other", text: "status address class", id: "terminacoes" }];
    for (const term of ["status", "address", "class"]) expect(searchChunks(term, sample)).toHaveLength(1);
  });
  it("prioriza termos raros e correspondências exatas", () => {
    const examples = [
      { ...chunks[0], id: "comum", contract: "Other", text: "fundo" },
      { ...chunks[0], id: "prefixo", contract: "Other", text: "fundos especiais" },
      { ...chunks[0], id: "raro", contract: "Other", text: "fundo carência" },
    ];
    expect(searchChunks("fundo carência", examples)[0].id).toBe("raro");
    expect(searchChunks("especial", examples)[0].id).toBe("prefixo");
    const exact = [{ ...examples[0], id: "prefixo", text: "bloqueiologia" }, { ...examples[0], id: "exato", text: "bloqueio" }];
    expect(searchChunks("bloqueio", exact)[0].id).toBe("exato");
  });
  it("ignora acentos, rejeita termos ausentes e mantém ordem estável com limite", () => {
    expect(searchChunks("carência", chunks)).toEqual(searchChunks("carencia", chunks));
    expect(searchChunks("carencia", chunks).map(c => c.id)).toEqual(["a", "b"]);
    expect(searchChunks("assunto inexistente", chunks)).toEqual([]);
    expect(searchChunks("carência", chunks, 1)).toHaveLength(1);
  });
});

describe("pacote real", () => {
  it("não recupera fontes para perguntas sem termos conhecidos", () => {
    for (const query of ["What is this?", "Is it raining?", "What is the issuer's private phone number?", "Who was the president?", "qual a cor do ceu mais bonito", "qual a cor do ceu", "ser tem foi pode"]) {
      expect(searchChunks(query, knowledgeChunks), query).toEqual([]);
    }
  });
  it("recupera as fontes esperadas dos casos de Q&A entre os cinco primeiros", () => {
    for (const item of cases.filter(item => item.category === "qa")) {
      const ids = searchChunks(item.question, knowledgeChunks, 5).map(chunk => chunk.id);
      for (const id of item.expect.cites ?? []) expect(ids, `${item.id}: ${item.question}`).toContain(id);
    }
  });
  it("encontra as perguntas sugeridas e jurisdições", () => {
    for (const [query, expected, contract] of [
      ["Quais são os riscos aceitos do projeto?", "risk.", ""],
      ["Qual a carência deste fundo?", "rule.carencia-cumprida", "LockupModule"],
      ["Quais jurisdições são permitidas?", "rule.jurisdicao-permitida", ""],
      ["Por que uma transferência pode ser bloqueada?", "rule.", ""],
      ["Como funciona a carência das cotas?", "rule.carencia-cumprida", "LockupModule"],
      ["Há resgate do tUSD pago?", "risk.nao-ha-resgate", ""],
    ]) {
      expect(searchChunks(query, knowledgeChunks, 5).some(c => c.id.startsWith(expected) || (contract && c.contract === contract)), query).toBe(true);
    }
  });
  it("encontra carência no LockupModule e abstém-se de consultas desconhecidas", () => {
    const found = searchChunks("carencia", knowledgeChunks, knowledgeChunks.length);
    expect(found.some(chunk => chunk.contract === "LockupModule" && getChunk(chunk.id)?.id === chunk.id)).toBe(true);
    expect(searchChunks("qual a cor do ceu", knowledgeChunks)).toEqual([]);
    expect(searchChunks("ser tem foi pode", knowledgeChunks)).toEqual([]);
  });
  it("não casa termos curtos dentro de outras palavras", () => {
    expect(searchChunks("xyz", [{ ...chunks[0], text: "axyzb", contract: "Other", name: "item" }])).toEqual([]);
  });
});
