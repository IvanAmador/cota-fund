import { describe, expect, it } from "vitest";
import { feedDetails, buildChainlinkRoundEvidence, buildNavEvidenceRows, formatAge, isSignedReportValid, navSourceLabel } from "./nav-evidence";
import { navAssetRows } from "./nav-evidence";

describe("evidências do NAV", () => {
  it("monta idade e frescor separados para cada feed", () => {
    const rows = buildNavEvidenceRows([
      { feed: "feed A", unitsPerShare: 1n, price: 2n, updatedAt: 990n, valueUsd6: 2n, maxAge: 20n },
      { feed: "feed B", unitsPerShare: 1n, price: 3n, updatedAt: 900n, valueUsd6: 3n, maxAge: 20n },
    ], 1_000);
    expect(rows.map((row) => [row.ageSeconds, row.fresh])).toEqual([[10, true], [100, false]]);
  });
  it("formata idades e identifica as fontes", () => {
    expect(formatAge(65)).toBe("1 min");
    expect(navSourceLabel(1)).toBe("Chainlink");
    expect(navSourceLabel(2)).toBe("Fallback assinado");
  });
  it("formata a rodada direta do feed com preço escalado", () => {
    const evidence = buildChainlinkRoundEvidence({ roundId: 42n, answer: 123_456_789n, updatedAt: 990n, decimals: 8 }, 1_000);
    expect(evidence).toMatchObject({ roundId: 42n, ageSeconds: 10, price: "1,23456789" });
  });
  it("identifica se o último relatório ainda está no prazo", () => {
    expect(isSignedReportValid({ valueUsd6: 20_000_000n, validUntil: 1_010n, nonce: 1n }, 1_000)).toBe(true);
    expect(isSignedReportValid({ valueUsd6: 20_000_000n, validUntil: 999n, nonce: 1n }, 1_000)).toBe(false);
  });
});

it("identifica feeds por endereço e usa fallback para desconhecidos", () => {
  expect(feedDetails("0x0FB99723Aee6f420beAD13e6bBB79b7E6F034298", 0)).toMatchObject({ name: "BTC/USD", decimals: 8 });
  expect(feedDetails("0x0FB99723Aee6f420beAD13e6bBB79b7E6F034298", 0).icon).toBe("btc");
  expect(feedDetails("0xcdb419E41134A9D88D5673067B33B64D7e21Fb6c", 0).icon).toBe("wsteth");
  expect(feedDetails("0x0000000000000000000000000000000000000001", 2)).toMatchObject({ name: "Ativo 3", icon: "placeholder" });
});

describe("linhas de ativos do NAV", () => {
  const btc = { feed: "0x0fb99723aee6f420bead13e6bbb79b7e6f034298", weightBps: 3000, qty: 2_019_448n, price: 5_295_000_000_000n, updatedAt: 100n, valueUsd6: 1_069_297_716n };
  it("linha do ativo legível", () => {
    const [row] = navAssetRows([btc], 3_564_325_720n, () => 8);
    expect(row.name).toBe("BTC/USD");
    expect(row.icon).toBe("btc");
    expect(row.quantity).toBe("0,0202 BTC");
    expect(row.unitPrice).toContain("52.950");
    expect(row.targetPct).toBe("30%");
    expect(row.currentPct).toBe("30%");
    expect(row).toMatchObject({ feed: btc.feed, symbol: "BTC", valueUsd6: btc.valueUsd6, updatedAt: 100n });
  });
  it("PL zero não divide por zero", () => {
    expect(navAssetRows([btc], 0n, () => 8)[0].currentPct).toBe("0%");
  });
});
