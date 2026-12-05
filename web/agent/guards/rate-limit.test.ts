import { describe, expect, it } from "vitest";
import { clientIp, createIpLimiter } from "@/agent/guards/rate-limit";

describe("limite por IP", () => {
  it("usa janela deslizante e contadores independentes", () => {
    let now = 0;
    const limiter = createIpLimiter(2, () => now);
    expect(limiter.allow("a")).toBe(true);
    now = 1000;
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(false);
    expect(limiter.allow("b")).toBe(true);
    now = 60000;
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(false);
  });
  it("seleciona o salto confiável a partir do fim", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "forjado, real" }), 1)).toBe("real");
    expect(clientIp(new Headers({ "x-forwarded-for": "forjado, real, proxy" }), 2)).toBe("real");
    expect(clientIp(new Headers())).toBe("unknown");
    expect(clientIp(new Headers({ "x-forwarded-for": "x".repeat(65) }))).toBe("unknown");
  });
  it("remove chaves ociosas e mantém as chaves ativas", () => {
    let now = 0;
    const limiter = createIpLimiter(1, () => now);
    for (let i = 0; i < 1000; i++) expect(limiter.allow(`antigo-${i}`)).toBe(true);
    now = 60000;
    expect(limiter.allow("ativo")).toBe(true);
    for (let i = 0; i < 999; i++) expect(limiter.allow(`novo-${i}`)).toBe(true);
    expect(limiter.allow("ativo")).toBe(false);
  });
  it("nega IP novo quando o teto de chaves ativas é atingido", () => {
    const limiter = createIpLimiter(1, () => 0);
    for (let i = 0; i < 1000; i++) expect(limiter.allow(`ip-${i}`)).toBe(true);
    expect(limiter.allow("excedente")).toBe(false);
    expect(limiter.allow("ip-0")).toBe(false);
  });
});
