import { describe, expect, it } from "vitest";
import { validateOnboardRequest } from "@/lib/onboard-request";

describe("validateOnboardRequest", () => {
  it("rejects invalid addresses, empty or overlong names, unsupported jurisdictions, and extra keys", () => {
    const base = { address: "0x0000000000000000000000000000000000000001", name: "Ana", jurisdiction: 1 };
    expect(validateOnboardRequest({ ...base, address: "not-an-address" })).toBeNull();
    expect(validateOnboardRequest({ ...base, name: " \n\t " })).toBeNull();
    expect(validateOnboardRequest({ ...base, name: "a".repeat(33) })).toBeNull();
    expect(validateOnboardRequest({ ...base, jurisdiction: 9 })).toBeNull();
    expect(validateOnboardRequest({ ...base, privateKey: "secret" })).toBeNull();
  });

  it("trims and removes control characters from a valid name", () => {
    expect(validateOnboardRequest({
      address: "0x0000000000000000000000000000000000000001",
      name: "  Ana\n\u0000 Silva  ",
      jurisdiction: 2,
    })).toEqual({
      address: "0x0000000000000000000000000000000000000001",
      name: "Ana Silva",
      jurisdiction: 2,
    });
  });
});
