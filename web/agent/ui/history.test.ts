import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { trimHistory } from "./history";

const message = (id: string, text: string): UIMessage => ({ id, role: "user", parts: [{ type: "text", text }, { type: "reasoning", text: "privado" }] });
describe("trimHistory", () => {
  it("preserva a última mensagem, só envia texto e respeita os limites", () => {
    const result = trimHistory(Array.from({ length: 8 }, (_, i) => message(String(i), "x".repeat(300))));
    expect(result.at(-1)?.id).toBe("7");
    expect(result.length).toBeLessThanOrEqual(6);
    expect(result.flatMap(m => m.parts).every(p => p.type === "text")).toBe(true);
    expect(result.reduce((n, m) => n + m.parts.reduce((s, p) => s + (p.type === "text" ? p.text.length : 0), 0), 0)).toBeLessThanOrEqual(1200);
  });
  it("preserva uma pergunta única mesmo acima do limite", () => {
    expect(trimHistory([message("last", "x".repeat(1501))])[0].parts[0]).toMatchObject({ text: "x".repeat(1501) });
  });
});
