import { describe, expect, it } from "vitest";
import { evaluateOperator, isSameOrigin } from "./operator-auth";
describe("autoriza??o de operador", () => {
  it("permite Anvil sem token, exceto no modo estrito", () => {
    expect(evaluateOperator(31337, undefined, null)).toEqual({ ok: true });
    expect(evaluateOperator(31337, undefined, null, true, true)).toMatchObject({ ok: false, status: 401 });
  });
  it("aceita a mesma origem com ou sem token configurado", () => {
    expect(evaluateOperator(84532, undefined, null, true)).toEqual({ ok: true });
    expect(evaluateOperator(84532, "segredo", "errado", true)).toEqual({ ok: true });
    expect(evaluateOperator(84532, undefined, null)).toMatchObject({ ok: false, status: 401 });
  });
  it("aceita token correto e exige token no modo estrito", () => {
    expect(evaluateOperator(84532, "segredo", "segredo", false, true)).toEqual({ ok: true });
    expect(evaluateOperator(84532, "segredo", "errado", true, true)).toMatchObject({ ok: false, status: 401, error: "Informe a chave de operador." });
  });
  it("verifica origem e host", () => {
    expect(isSameOrigin(new Headers({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOrigin(new Headers({ origin: "https://site.test:3000", host: "site.test:3000" }))).toBe(true);
    expect(isSameOrigin(new Headers({ origin: "https://site.test.evil", host: "site.test" }))).toBe(false);
    expect(isSameOrigin(new Headers({ origin: "null", host: "site.test" }))).toBe(false);
  });
});
