import { describe, expect, it } from "vitest";
import { assembleTimeline, evidenceCounts, evidenceState, filterEvidence, relativeAge, transferBlockedText, withFund, dedupeEvidence, moduleContracts, type EvidenceEntry } from "./evidence";

const entry = (blockNumber: bigint, kind: EvidenceEntry["kind"], logIndex = 0): EvidenceEntry => ({
  blockNumber, logIndex, kind, title: kind, description: "", eventName: kind,
  timestamp: 0, hash: "0x1234567890abcdef",
});

describe("evidências", () => {
  it("ordena mais recentes primeiro, conta bloqueios e operações e formata em português", () => {
    const entries = [entry(2n, "Transferida"), entry(3n, "Bloqueada"), entry(3n, "Recusada", 2)];
    expect(assembleTimeline(entries).map((item) => item.kind)).toEqual(["Recusada", "Bloqueada", "Transferida"]);
    expect(evidenceCounts(entries)).toEqual({ blocked: 2, operations: 1 });
    expect(evidenceState(entries[1])).toBe("bloqueado");
    expect(evidenceState(entry(4n, "Liquidada"))).toBe("permitido");
    expect(relativeAge(0, 120_000)).toBe("há 2 min");
    expect(transferBlockedText(3, 9n, "0x1111111111111111111111111111111111111111", "0x2222222222222222222222222222222222222222", (address) => address === "0x1111111111111111111111111111111111111111" ? "Helena Duarte" : "Carlos Whitfield")).toContain("Helena Duarte tentou enviar cotas para Carlos Whitfield");
  });
});

describe("filtros e rótulos de fundo", () => {
  it("evento de identidade é global: não carrega o fundo", () => {
    const fundo = { fund: "0x1111111111111111111111111111111111111111", fundSymbol: "CBC" };
    expect(withFund(entry(1n, "Identidade atualizada"), fundo)).not.toHaveProperty("fundSymbol");
    expect(withFund(entry(1n, "Identidade atualizada"), fundo)).not.toHaveProperty("fund");
    expect(withFund(entry(1n, "Transferida"), fundo)).toMatchObject(fundo);
  });
  it("filtra por selo", () => {
    const todos = (["Liquidada", "Recusada", "Transferida", "Bloqueada", "Identidade atualizada"] as const).map((kind, i) => entry(BigInt(i), kind));
    expect(filterEvidence(todos, "todos")).toHaveLength(5);
    expect(filterEvidence(todos, "bloqueios").map((e) => e.kind)).toEqual(["Recusada", "Bloqueada"]);
    expect(filterEvidence(todos, "operacoes").map((e) => e.kind)).toEqual(["Liquidada", "Transferida"]);
    expect(filterEvidence(todos, "identidade").map((e) => e.kind)).toEqual(["Identidade atualizada"]);
  });
});

describe("correções da revisão", () => {
  it("evento global lido por vários fundos aparece uma vez", () => {
    const a = entry(1n, "Identidade atualizada");
    expect(dedupeEvidence([a, { ...a }, { ...a, logIndex: 1 }])).toHaveLength(2);
  });
  it("lista os módulos com nome legível, sem contador, tesouraria ou repetidos", () => {
    const rows = moduleContracts({ fund0_router: "0x1111111111111111111111111111111111111111", fund2_fallbackOracle: "0x2222222222222222222222222222222222222222", fundCount: "3", treasury: "0x3333333333333333333333333333333333333333", market: "0x4444444444444444444444444444444444444444" }, (index) => ["CBC", "ETHS", "BTCC"][index]);
    expect(rows).toEqual([
      { name: "CBC · Roteador de NAV", address: "0x1111111111111111111111111111111111111111" },
      { name: "BTCC · Oráculo de fallback", address: "0x2222222222222222222222222222222222222222" },
    ]);
  });
});
