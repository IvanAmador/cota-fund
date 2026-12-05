import { describe, expect, it } from "vitest";
import { allowGlobalOnboard, isSameOrigin, onboardMaxPerHour } from "./onboard-guard";

describe("isSameOrigin", () => {
  it("aceita ausência de Origin e host igual", () => {
    expect(isSameOrigin(null, "app.test")).toBe(true);
    expect(isSameOrigin("https://app.test", "app.test")).toBe(true);
    expect(isSameOrigin("http://localhost:3000", "localhost:3000")).toBe(true);
  });
  it("recusa host diferente, Origin inválido ou host ausente", () => {
    expect(isSameOrigin("https://evil.test", "app.test")).toBe(false);
    expect(isSameOrigin("http://localhost:3001", "localhost:3000")).toBe(false);
    expect(isSameOrigin("lixo", "app.test")).toBe(false);
    expect(isSameOrigin("https://app.test", null)).toBe(false);
  });
});

describe("onboardMaxPerHour", () => {
  it("usa 30 por padrão e para valores inválidos", () => {
    expect(onboardMaxPerHour(undefined)).toBe(30);
    expect(onboardMaxPerHour("")).toBe(30);
    expect(onboardMaxPerHour("abc")).toBe(30);
    expect(onboardMaxPerHour("0")).toBe(30);
    expect(onboardMaxPerHour("-2")).toBe(30);
  });
  it("lê inteiros positivos", () => expect(onboardMaxPerHour("5")).toBe(5));
});

describe("allowGlobalOnboard", () => {
  it("bloqueia ao atingir o teto e libera quando a janela expira", () => {
    let hits: number[] = [];
    for (let i = 0; i < 2; i += 1) { const r = allowGlobalOnboard(hits, 1000 + i, 2); expect(r.allowed).toBe(true); hits = r.hits; }
    const blocked = allowGlobalOnboard(hits, 2000, 2);
    expect(blocked.allowed).toBe(false);
    expect(blocked.hits).toHaveLength(2);
    expect(allowGlobalOnboard(blocked.hits, 1000 + 3_600_001, 2).allowed).toBe(true);
  });
});
