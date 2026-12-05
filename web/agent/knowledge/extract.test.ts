import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { buildKnowledge, extractChunks } from "./extract.mjs";

describe("extractChunks", () => {
  it("extrai declarações, NatSpec, linhas, hash e sobrecargas com chaves aninhadas", () => {
    const content = `contract Demo {
    /// Primeiro
    function go() external { if (true) { uint x = 1; } }
    /** Segundo */
    function go(uint x) external;
    event Done(uint x);
    error Failed();
}`;
    const chunks = extractChunks({ path: "Demo.sol", content });
    expect(chunks.map(c => c.id)).toEqual(["Demo.function.go", "Demo.function.go#2", "Demo.event.Done", "Demo.error.Failed"]);
    expect(chunks[0].text).toContain("/// Primeiro");
    expect(chunks[1].text).toContain("/** Segundo */");
    expect(chunks.map(c => [c.startLine, c.endLine])).toEqual([[2, 3], [4, 5], [6, 6], [7, 7]]);
    expect(chunks.every(c => c.sourceSha === createHash("sha256").update(content).digest("hex"))).toBe(true);
  });
});

it("normaliza CRLF no hash e ignora bullets removidos, mantendo IDs curtos e únicos", () => {
  const source = "contract A {\nfunction f() external;\n}";
  expect(extractChunks({ path: "A.sol", content: source })[0].sourceSha).toBe(extractChunks({ path: "A.sol", content: source.replace(/\n/g, "\r\n") })[0].sourceSha);
  const markdown = (rules: string) => buildKnowledge({ sources: [], deployment: {}, readme: "", rules })[0].sourceSha;
  expect(markdown("## a\r\nb")).toBe(markdown("## a\nb"));
  const readme = "### Riscos aceitos\n- (removido) conteúdo antigo\n- O emissor pode alterar os parâmetros do fundo rapidamente hoje.\n- O emissor pode alterar os parâmetros do fundo rapidamente amanhã.\n";
  const risks = buildKnowledge({ sources: [], deployment: {}, readme, rules: "" });
  expect(risks).toHaveLength(2);
  expect(risks.map(r => r.id)).toEqual(["risk.emissor-alterar-parametros-fundo-rapidamente", "risk.emissor-alterar-parametros-fundo-rapidamente-2"]);
  expect(risks[0].text).toContain("rapidamente hoje");
  const collision = buildKnowledge({ sources: [], deployment: {}, readme: "### Riscos aceitos\n- Mesmo risco aqui.\n- Mesmo risco aqui!\n", rules: "" });
  expect(collision.map(r => r.id)).toEqual(["risk.mesmo-risco-aqui", "risk.mesmo-risco-aqui-2"]);
});
