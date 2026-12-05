import { describe, expect, it } from "vitest";
import { searchKnowledge } from "@/agent/tools/knowledge/search";
import { deployment } from "./generated/deployment";
import { HOME_CONTRACTS, explainQuestion } from "./home-contracts";

describe("contratos da home", () => {
  it("lista os sete contratos do deploy", () => {
    expect(HOME_CONTRACTS.map(c => c.name)).toEqual(["Registro de identidades", "Mercado secundário", "Factory", "tUSD", "Fundo CBC", "Fundo ETHS", "Fundo BTCC"]);
    expect(HOME_CONTRACTS.map(c => c.address)).toEqual([deployment.registry, deployment.market, deployment.factory, deployment.usd, deployment.fund0_token, deployment.fund1_token, deployment.fund2_token]);
  });
  it("monta a pergunta", () => expect(explainQuestion("tUSD")).toBe("Explique o contrato tUSD."));
  it.each(HOME_CONTRACTS)("o assistente tem fonte sobre $name, com o endereço do deploy", ({ name, address }) => {
    for (const query of [explainQuestion(name), `contrato ${name}`]) {
      const found = searchKnowledge(query).find(chunk => chunk.name === `Contrato ${name}`);
      expect(found?.text).toContain(address);
      expect(found?.address).toBe(address);
    }
  });
});
