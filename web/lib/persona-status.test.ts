import { describe, expect, it } from "vitest";
import { personaStatus } from "./persona-status";

const ok = { approved: true, frozen: false, jurisdiction: 1, allowed: true, released: 5n, balance: 5n };

describe("situação da pessoa em /entrar", () => {
  it("apta", () => expect(personaStatus(ok)).toEqual({ estado: "permitido", rotulo: "Sem restrições" }));
  it("jurisdição recusada pelo fundo", () => expect(personaStatus({ ...ok, jurisdiction: 9, allowed: false })).toEqual({ estado: "bloqueado", rotulo: "Jurisdição não pode receber" }));
  it("o emissor liberou a jurisdição", () => expect(personaStatus({ ...ok, jurisdiction: 9, allowed: true }).rotulo).toBe("Sem restrições"));
  it("não aprovada e congelada têm precedência", () => {
    expect(personaStatus({ ...ok, approved: false, allowed: false }).rotulo).toBe("Não aprovada");
    expect(personaStatus({ ...ok, frozen: true }).rotulo).toBe("Congelada");
  });
  it("em carência", () => expect(personaStatus({ ...ok, released: 1n })).toEqual({ estado: "pendente", rotulo: "Em carência" }));
});
