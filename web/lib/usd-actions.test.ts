import { describe, expect, it } from "vitest";
import { encodeErrorResult } from "viem";
import { faucetCooldown, parseUsdInput } from "./contracts/usd";
import { MockUSDAbi } from "./contracts/f5-abi";
import { translateContractError } from "./revert-translation";

describe("faucetCooldown", () => {
  it("returns zero when the faucet has not been used", () => {
    expect(faucetCooldown(0n, 0n, 1_000n)).toBe(0);
  });

  it("returns the remaining part of the one-hour window", () => {
    expect(faucetCooldown(1_000n, 10_000_000_000n, 2_200n)).toBe(2_400);
  });
});

describe("parseUsdInput", () => {
  it.each([
    ["1.000", 1_000_000_000n],
    ["1.000,50", 1_000_500_000n],
    ["1000,5", 1_000_500_000n],
    ["1000.5", 1_000_500_000n],
    ["10", 10_000_000n],
    ["0,000001", 1n],
    ["1.234.567", 1_234_567_000_000n],
    ["0.500", 500_000n],
    ["0.123", 123_000n],
    ["0.001", 1_000n],
  ])("aceita %s", (text, expected) => expect(parseUsdInput(text)).toBe(expected));

  it.each(["", "abc", "0", "0,00", "-5", "1,2,3", "1.0000000", "1,0000001", "1..0", "1.00,5,1"])("recusa %j", (text) => {
    expect(parseUsdInput(text)).toBeNull();
  });
});

describe("USD contract error translations", () => {
  it("explains insufficient tUSD balance in Portuguese", () => {
    const error = {
      raw: encodeErrorResult({ abi: MockUSDAbi, errorName: "ERC20InsufficientBalance", args: ["0x0000000000000000000000000000000000000001", 1n, 2n] }),
    };
    expect(translateContractError(error, [MockUSDAbi])).toMatch(/saldo.*tUSD/i);
  });

  it("formats FaucetLimit seconds as a readable duration", () => {
    const error = { raw: encodeErrorResult({ abi: MockUSDAbi, errorName: "FaucetLimit", args: [1_800n] }) };
    expect(translateContractError(error, [MockUSDAbi])).toContain("30 minutos");
  });
});
