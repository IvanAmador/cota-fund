import { describe, expect, it } from "vitest";
import { PERSONAS, personaAddress } from "@/lib/personas";
import { personaIdentity } from "./identity";

describe("identidade da persona", () => {
  it("identifica todas as personas seed independentemente da caixa", () => {
    for (const persona of PERSONAS) {
      const address = personaAddress(persona.id);
      const expected = { nome: persona.completo, papel: persona.situacao };
      expect(personaIdentity(address)).toEqual(expected);
      expect(personaIdentity(address.toUpperCase())).toEqual(expected);
    }
  });

  it("identifica convidados e a ausência de endereço", () => {
    expect(personaIdentity("0x0000000000000000000000000000000000000001")).toEqual({ nome: "Convidado", papel: "investidor convidado" });
    expect(personaIdentity(undefined)).toBeNull();
  });
});
