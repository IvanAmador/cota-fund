import { describe, expect, it } from "vitest";
import { parseTestResults } from "./test-results";

describe("parseTestResults", () => {
  it("lê os perfis padrão e fork", () => {
    const markdown = "- **Perfil padrão: 206 testes passam, 0 falham**, em 17 suites.\n- **Perfil fork: 5 testes passam, 0 falham**, em 1 suite.";
    expect(parseTestResults(markdown)).toEqual({ standard: "206", fork: "5" });
  });
  it("tolera documento ausente ou sem resumo", () => {
    expect(parseTestResults("")).toEqual({ standard: "indisponível", fork: "indisponível" });
  });
});

describe("Docs/test-results.md real", () => {
  it("o documento do repositório é interpretável (sem 'indisponível')", async () => {
    const { readFileSync } = await import("node:fs");
    const md = readFileSync(new URL("../../Docs/test-results.md", import.meta.url), "utf8");
    const r = parseTestResults(md);
    expect(Number(r.standard)).toBeGreaterThan(0);
    expect(Number(r.fork)).toBeGreaterThan(0);
  });
});
