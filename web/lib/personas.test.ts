import { describe, expect, it } from "vitest";
import { PERSONAS, getPersona, personaAddress } from "./personas";
import { createGuest, guestId } from "./guests";

describe("personas", () => {
  it("tem cinco personas A a E com endereços distintos", () => {
    expect(PERSONAS.map((p) => p.id)).toEqual(["A", "B", "C", "D", "E"]);
    const enderecos = PERSONAS.map((p) => personaAddress(p.id));
    expect(new Set(enderecos).size).toBe(5);
  });

  it("descreve Beatriz pelo que a tela dela demonstra", () => {
    expect(getPersona("C")?.testa).toBe("Bloqueio de carteira não aprovada");
  });

  it("deriva a mesma chave do Seed.s.sol", () => {
    // cast wallet address --private-key $(cast keccak "hackglina-persona-A")
    expect(personaAddress("A")).toBe("0x895F8930b0D554912d6cC7ae59A493DB51E1b0Ca");
    expect(personaAddress("E")).toBe("0xd60E51cbb605eA2E90503cb7254d290099B44ebC");
  });

  it("mantém a lista fixa e resolve personas convidadas", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, String(value)); },
        removeItem: (key: string) => { store.delete(key); },
        clear: () => store.clear(),
      },
    });
    const before = PERSONAS.map((persona) => persona.id);
    expect(getPersona("A")).toEqual(PERSONAS[0]);
    const { record } = createGuest("Lia", 1);
    expect(getPersona(guestId(record.address))).toMatchObject({
      id: guestId(record.address), nome: "Lia", completo: "Lia", avatar: "/avatars/guest.svg", testa: "Investidor novo",
    });
    expect(PERSONAS.map((persona) => persona.id)).toEqual(before);
    expect(before).toEqual(["A", "B", "C", "D", "E"]);
  });
});
