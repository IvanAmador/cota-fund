import { describe, expect, it } from "vitest";
import { buildNavReport, parseFallbackNav } from "./oracle-report";

describe("relatório NAV fallback", () => {
  it("usa nonce seguinte e validade limitada pelo maxAge do contrato", () => {
    expect(buildNavReport({ navUsd6: 20_000_000n, ts: 1_000n, maxAge: 3_600n, lastNonce: 4n, now: 1_200n })).toEqual({ navUsd6: 20_000_000n, ts: 1_000n, validUntil: 4_600n, nonce: 5n });
  });
  it("rejeita NAV zero e relatórios que expirariam antes de serem enviados", () => {
    expect(() => buildNavReport({ navUsd6: 0n, ts: 1n, maxAge: 20n, lastNonce: 0n, now: 2n })).toThrow();
    expect(() => buildNavReport({ navUsd6: 1n, ts: 1n, maxAge: 1n, lastNonce: 0n, now: 3n })).toThrow();
  });
  it("não ultrapassa os campos uint64 do contrato", () => {
    const lastNonce = (1n << 64n) - 1n;
    expect(() => buildNavReport({ navUsd6: 1n, ts: 1n, maxAge: 1n, lastNonce, now: 1n })).toThrow("uint64");
  });
  it("interpreta FALLBACK_NAV_USD6 nas unidades do contrato", () => {
    expect(parseFallbackNav(undefined)).toBe(20_000_000n);
    expect(parseFallbackNav("20000000")).toBe(20_000_000n);
    expect(() => parseFallbackNav("20.125")).toThrow();
    expect(() => parseFallbackNav("0")).toThrow();
  });
});
