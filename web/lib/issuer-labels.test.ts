import { describe, expect, it } from "vitest";
import { issuerDoneMessage } from "./issuer-labels";
import type { IssuerAction } from "./issuer-request";

const todas: Record<IssuerAction, true> = { createFund: true, revoke: true, approve: true, freeze: true, unfreeze: true, remove: true, attest: true, setMaxBps: true, setLockup: true, setJurisdictionAllowed: true };

describe("confirmações do emissor", () => {
  it("revogação em português", () => {
    expect(issuerDoneMessage("revoke", "Rafael Moreira")).toBe("Aprovação de Rafael Moreira revogada. A carteira não envia nem recebe até nova aprovação.");
  });
  it("nenhuma ação expõe o nome em inglês", () => {
    for (const action of Object.keys(todas) as IssuerAction[]) {
      const texto = issuerDoneMessage(action, "Rafael Moreira");
      expect(texto.length).toBeGreaterThan(10);
      expect(texto.toLowerCase()).not.toContain(action.toLowerCase());
      expect(texto).not.toMatch(/\b(revoke|approve|freeze|unfreeze|remove|attest)\b/i);
    }
  });
});
