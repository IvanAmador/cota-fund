import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { buildKnowledge } from "./extract.mjs";
import chunks from "./generated/chunks.json";
import type { Chunk } from "./chunks";

const read = (path: string) => readFileSync(path, "utf8");
const sources = (dir: string, prefix = ""): { path: string; content: string }[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  return entry.isDirectory() ? sources(join(dir, entry.name), path) : entry.name.endsWith(".sol") ? [{ path, content: read(join(dir, entry.name)) }] : [];
});
describe("conhecimento gerado", () => {
  it("mantém linhas e hashes das fontes atuais; rode npm run agent:knowledge", () => {
    for (const chunk of chunks as unknown as Chunk[]) {
      const source = read(chunk.kind === "rule" ? "agent/knowledge/rules.md" : chunk.kind === "contract" ? "agent/knowledge/contracts.md" :chunk.kind === "risk" ? "../README.md" : `../contracts/src/${chunk.file}`);
      expect(chunk.startLine, "rode npm run agent:knowledge").toBeGreaterThan(0);
      expect(chunk.endLine, "rode npm run agent:knowledge").toBeGreaterThanOrEqual(chunk.startLine);
      expect(chunk.endLine, "rode npm run agent:knowledge").toBeLessThanOrEqual(source.split("\n").length);
      expect(chunk.sourceSha, "rode npm run agent:knowledge").toBe(createHash("sha256").update(source.replace(/\r\n/g, "\n")).digest("hex"));
    }
  });
  it("é idêntico à regeneração em memória", () => {
    const actual = buildKnowledge({ sources: sources("../contracts/src"), deployment: JSON.parse(read(`../contracts/deployments/${process.env.NEXT_PUBLIC_CHAIN_ID || "84532"}.json`)), readme: read("../README.md"), rules: read("agent/knowledge/rules.md"), contracts: read("agent/knowledge/contracts.md") });
    expect(actual, "rode npm run agent:knowledge").toEqual(chunks);
  });
});
