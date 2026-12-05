import { describe, expect, it } from "vitest";
import { parseMarkdown, safeLink } from "./markdown";

describe("markdown seguro", () => {
  it("interpreta tabela com alinhamento e conteúdo inline", () => {
    expect(parseMarkdown("| Fundo | Cotas | Liberadas | Bloqueadas |\n|---|---:|---:|---:|\n| Cripto Blue-chip (CBC) | 43 | 43 | 0 |")).toEqual([{ type: "table", alignments: ["left", "right", "right", "right"], header: [[{ type: "text", text: "Fundo" }], [{ type: "text", text: "Cotas" }], [{ type: "text", text: "Liberadas" }], [{ type: "text", text: "Bloqueadas" }]], rows: [[[{ type: "text", text: "Cripto Blue-chip (CBC)" }], [{ type: "text", text: "43" }], [{ type: "text", text: "43" }], [{ type: "text", text: "0" }]]] }]);
    expect(parseMarkdown("A | B | C\n:--- | :---: | ---:\n**forte** | `código` | [fonte](/x) [[src:A]]")[0]).toEqual({ type: "table", alignments: ["left", "center", "right"], header: [[{ type: "text", text: "A" }], [{ type: "text", text: "B" }], [{ type: "text", text: "C" }]], rows: [[[{ type: "strong", children: [{ type: "text", text: "forte" }] }], [{ type: "code", text: "código" }], [{ type: "link", href: "/x", children: [{ type: "text", text: "fonte" }] }, { type: "text", text: " [[src:A]]" }]]] });
  });
  it("mantém tabelas malformadas como texto", () => {
    for (const text of ["| A | B |\n|---|\n| 1 | 2 |", "| A | B |\n|---|---|\n| 1 |", "| A | B |\n|---|---|\n| 1 | 2 | 3 |"]) {
      expect(parseMarkdown(text)).toEqual([{ type: "paragraph", children: [{ type: "text", text }] }]);
    }
  });
  it("interpreta títulos, código cercado e linha horizontal", () => {
    expect(parseMarkdown("# Um\n## Dois\n### Três\n#### Quatro\n\n```ts\n<script>\n---\n```\n\n---")).toEqual([
      ...["Um", "Dois", "Três", "Quatro"].map((text, index) => ({ type: "heading", level: index + 1, children: [{ type: "text", text }] })),
      { type: "codeBlock", text: "<script>\n---" }, { type: "thematicBreak" },
    ]);
    expect(parseMarkdown("```\nsem fechamento")).toEqual([{ type: "codeBlock", text: "sem fechamento" }]);
  });
  it("interpreta parágrafos, estilos, código e listas", () => {
    expect(parseMarkdown("**Fundo** e *risco* com `código`\n\n- um\n- dois\n\n1. primeiro\n2. segundo")).toEqual([
      { type: "paragraph", children: [{ type: "strong", children: [{ type: "text", text: "Fundo" }] }, { type: "text", text: " e " }, { type: "em", children: [{ type: "text", text: "risco" }] }, { type: "text", text: " com " }, { type: "code", text: "código" }] },
      { type: "list", ordered: false, items: [[{ type: "text", text: "um" }], [{ type: "text", text: "dois" }]] },
      { type: "list", ordered: true, items: [[{ type: "text", text: "primeiro" }], [{ type: "text", text: "segundo" }]] },
    ]);
  });
  it("mantém citações e HTML como texto e preserva quebras em parágrafos", () => {
    expect(parseMarkdown("**fonte [[src:A]]**\n<script>")[0]).toEqual({ type: "paragraph", children: [{ type: "strong", children: [{ type: "text", text: "fonte [[src:A]]" }] }, { type: "text", text: "\n<script>" }] });
  });
  it("permite apenas links internos absolutos ou HTTPS válidos", () => {
    for (const url of ["/fundos/1", "https://example.com/a"]) expect(safeLink(url)).toBe(true);
    for (const url of ["//evil.test", "/\\evil.test", "javascript:alert(1)", "http://example.com", "https://user@example.com", "https://example.com/\npath"]) expect(safeLink(url)).toBe(false);
    expect(parseMarkdown("[seguro](/fundos) [ruim](javascript:alert(1))")[0]).toEqual({ type: "paragraph", children: [{ type: "link", href: "/fundos", children: [{ type: "text", text: "seguro" }] }, { type: "text", text: " [ruim](javascript:alert(1))" }] });
  });
});
