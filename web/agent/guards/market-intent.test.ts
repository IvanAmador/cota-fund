import { describe, expect, it } from "vitest";
import { DEVIATION_LIMIT_BPS, priceFromNav, validitySeconds } from "./market-intent";

describe("market intent helpers", () => {
  it("calcula preço e validade com divisão inteira", () => {
    expect(priceFromNav(20_140_000n, 0)).toBe(20_140_000n);
    expect(priceFromNav(20_140_000n, 200)).toBe(20_542_800n);
    expect(priceFromNav(3n, -1)).toBe(2n);
    expect([validitySeconds("1h"), validitySeconds("24h"), validitySeconds("7d")]).toEqual([3600n, 86400n, 604800n]);
    expect(DEVIATION_LIMIT_BPS).toBe(5000);
  });
});
