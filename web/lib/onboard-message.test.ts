import { describe, expect, it } from "vitest";
import { onboardMessage } from "./onboard-message";

describe("onboardMessage", () => {
  it("traduz endereço já cadastrado", () => {
    expect(onboardMessage(409, { error: "Já cadastrado." })).toBe("Este endereço já foi cadastrado.");
  });

  it("traduz indisponibilidade do onboarding", () => {
    expect(onboardMessage(503, { error: "Carteiras de onboarding não configuradas." })).toBe("Onboarding indisponível no momento.");
  });

  it("traduz limite de pedidos", () => {
    expect(onboardMessage(429, { error: "Limite de 20 pedidos por minuto excedido." })).toBe("Limite de tentativas atingido. Tente novamente em alguns instantes.");
  });

  it("usa a mensagem do corpo em erro de validação", () => {
    expect(onboardMessage(400, { error: "Endereço, nome ou jurisdição inválidos." })).toBe("Endereço, nome ou jurisdição inválidos.");
  });

  it("pede nova tentativa em 502 e falha de rede, pois a conta pode já existir", () => {
    expect(onboardMessage(502, {})).toMatch(/pode já existir/);
    expect(onboardMessage(0, {})).toMatch(/pode já existir/);
  });

  it("não mostra mensagem em sucesso", () => {
    expect(onboardMessage(200, {})).toBe("");
  });
});
