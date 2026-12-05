import { describe, expect, it } from "vitest";
import { allowIssuerRequest, validateIssuerRequest } from "./issuer-request";
import { personaAddress } from "./personas";

describe("signer do fundo", () => {
  it("ignora qualquer signer enviado pelo cliente", () => {
    const result = validateIssuerRequest({ action: "createFund", symbol: "NOVA", name: "Fundo", fallbackSigner: "valor ignorado", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 5000, assetDecimals: 18 }] });
    expect(result).not.toBeNull();
    expect(result).not.toHaveProperty("fallbackSigner");
  });
});

describe("validação da rota do emissor", () => {
  it("aceita operações permitidas e rejeita chaves e valores fora da allowlist", () => {
    expect(validateIssuerRequest({ action: "revoke", persona: "E" })).toEqual({ action: "revoke", persona: "E" });
    expect(validateIssuerRequest({ action: "approve", persona: "A", jurisdiction: 1 })).not.toBeNull();
    expect(validateIssuerRequest({ action: "freeze", persona: "B" })?.action).toBe("freeze");
    expect(validateIssuerRequest({ action: "unfreeze", persona: "B" })?.action).toBe("unfreeze");
    expect(validateIssuerRequest({ action: "createFund", symbol: "NOVA", name: "Fundo Novo", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 5000, assetDecimals: 18 }] })?.action).toBe("createFund");
    expect(validateIssuerRequest({ action: "attest", valueUsd6: "100000000000", validUntil: 1_900_000_000, fund: 0 })?.action).toBe("attest");
    expect(validateIssuerRequest({ action: "setMaxBps", maxBps: 10000, fund: 1 })?.maxBps).toBe(10000);
    expect(validateIssuerRequest({ action: "createFund", symbol: "NOVA", name: "Fundo Novo", maxBps: 10000, authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 5000, assetDecimals: 18 }] })?.maxBps).toBe(10000);
    expect(validateIssuerRequest({ action: "setLockup", seconds: 604800 })?.seconds).toBe(604800);
    expect(validateIssuerRequest({ action: "setJurisdictionAllowed", jurisdiction: 9, allowed: false })?.allowed).toBe(false);
    const invalid = [
      { action: "revoke", persona: "Z" }, { action: "approve", persona: "A", jurisdiction: 3 },
      { action: "revoke", persona: "A", extra: true }, { action: "setMaxBps", maxBps: 10001 }, { action: "createFund", symbol: "NOVA", name: "Fundo Novo", maxBps: 50, authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 5000, assetDecimals: 18 }] },
      { action: "setMaxBps", maxBps: 0 }, { action: "setLockup", seconds: 59 },
      { action: "setLockup", seconds: 604801 }, { action: "setJurisdictionAllowed", jurisdiction: 3, allowed: true },
      { action: "setJurisdictionAllowed", jurisdiction: 1, allowed: "yes" },
      { action: "attest", valueUsd6: "-1", validUntil: 1_900_000_000 },
      { action: "attest", valueUsd6: "1000000", validUntil: 1_900_000_000, fund: 100 },
      { action: "createFund", symbol: "nova", name: "Fundo", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 5000, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 99, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 1000, assetDecimals: 18 }, { feed: "0x2222222222222222222222222222222222222222", weightBps: 1000, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 6000, assetDecimals: 18 }, { feed: "0x3333333333333333333333333333333333333333", weightBps: 4001, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 1000, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", authorizedShares: "0", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 1000, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", authorizedShares: "1000", initialNavUsd6: "9999", basket: [{ feed: "0x2222222222222222222222222222222222222222", weightBps: 1000, assetDecimals: 18 }] },
      { action: "createFund", symbol: "NOVA", name: "Fundo", authorizedShares: "1000", initialNavUsd6: "20000000", basket: [{ feed: "0x2222222222222222222222222222222222222222", unitsPerShare: "1", assetDecimals: 18 }] },
    ];
    for (const value of invalid) expect(validateIssuerRequest(value)).toBeNull();
  });
  it("aceita alvos por endereço e exige exatamente um alvo válido", () => {
    const address = "0x1111111111111111111111111111111111111111";
    expect(validateIssuerRequest({ action: "revoke", address })).toEqual({ action: "revoke", address });
    expect(validateIssuerRequest({ action: "approve", address, jurisdiction: 2 })).toEqual({ action: "approve", address, jurisdiction: 2 });
    expect(validateIssuerRequest({ action: "freeze", address })?.address).toBe(address);
    expect(validateIssuerRequest({ action: "unfreeze", address })?.address).toBe(address);
    expect(validateIssuerRequest({ action: "revoke", address: "not-an-address" })).toBeNull();
    expect(validateIssuerRequest({ action: "revoke", persona: "A", address })).toBeNull();
    expect(validateIssuerRequest({ action: "revoke" })).toBeNull();
  });
  it("remove aceita só endereço de convidado", () => {
    const address = "0x1111111111111111111111111111111111111111";
    expect(validateIssuerRequest({ action: "remove", address })).toEqual({ action: "remove", address });
    expect(validateIssuerRequest({ action: "remove", persona: "A" })).toBeNull();
    expect(validateIssuerRequest({ action: "remove" })).toBeNull();
    const persona = personaAddress("A");
    expect(validateIssuerRequest({ action: "remove", address: persona })).toBeNull();
    expect(validateIssuerRequest({ action: "remove", address: persona.toLowerCase() })).toBeNull();
  });
  it("limita pedidos do emissor a 20 por minuto", () => {
    let hits: number[] = [];
    for (let i = 0; i < 20; i += 1) hits = allowIssuerRequest(hits, 1_000).hits;
    expect(allowIssuerRequest(hits, 1_000).allowed).toBe(false);
    expect(allowIssuerRequest(hits, 62_000).allowed).toBe(true);
  });
});
