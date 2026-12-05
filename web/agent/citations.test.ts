import { describe, expect, it } from "vitest";
import { citationUrl, parseCitations } from "./citations";
import type { Chunk } from "./knowledge/chunks";

describe("citações", () => {
  it("separa marcadores válidos, desconhecidos e malformados", () => {
    const id = "FundToken.function.transfer";
    expect(parseCitations(`texto [[src:${id}]] fim`, new Set([id]))).toEqual([{ type: "text", text: "texto " }, { type: "cite", id, valid: true }, { type: "text", text: " fim" }]);
    expect(parseCitations(`[[src:${id}]]`, new Set())).toEqual([{ type: "cite", id, valid: false }]);
    expect(parseCitations("[[src:bad id]]", new Set())).toEqual([{ type: "text", text: "[[src:bad id]]" }]);
  });
  it("monta links somente a partir de endereço e explorador https", () => {
    const chunk: Chunk = { id: "x", kind: "function", contract: "X", name: "x", file: "x.sol", startLine: 1, endLine: 1, sourceSha: "x", text: "https://evil.test", address: `0x${"a".repeat(40)}` };
    expect(citationUrl(chunk, "https://example.com")).toBe(`https://example.com/address/${chunk.address}#code`);
    expect(citationUrl(chunk, null)).toBeNull();
    expect(citationUrl(chunk, "javascript:alert(1)")).toBeNull();
    expect(citationUrl(chunk, "http://example.com")).toBeNull();
    expect(citationUrl({ ...chunk, address: "https://evil.test" }, "https://example.com")).toBeNull();
    expect(citationUrl({ ...chunk, address: undefined }, "https://example.com")).toBeNull();
  });
});
