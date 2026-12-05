import { describe, expect, it } from "vitest";
import { excludePersonas, filterRegistered } from "./identity";
import { PERSONAS, personaAddress } from "@/lib/personas";

describe("cadastro atual", () => {
  const a = { address: "0x1111111111111111111111111111111111111111" as const };
  const b = { address: "0x2222222222222222222222222222222222222222" as const };

  it("mostra só quem tem cadastro", async () => {
    expect(await filterRegistered([a, b], async (who) => (who === a.address ? 1 : 0))).toEqual([a]);
  });

  it("mantém o item quando a leitura falha", async () => {
    expect(await filterRegistered([a], async () => { throw new Error("rpc"); })).toEqual([a]);
  });
});

describe("endereços aprovados", () => {
  it("exclui as personas fixas sem remover convidados ou duplicatas", () => {
    const guest = "0x1111111111111111111111111111111111111111" as const;
    const addresses = [personaAddress(PERSONAS[0].id), guest, personaAddress(PERSONAS[4].id), guest];
    expect(excludePersonas(addresses)).toEqual([guest, guest]);
  });
});
