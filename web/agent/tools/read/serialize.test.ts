import { describe, expect, it } from "vitest";
import { toJson } from "./serialize";

describe("toJson", () => {
  it("serializa bigints recursivamente", () => {
    const value = toJson({ a: 10n, b: [1n, { c: 2n }] });
    expect(value).toEqual({ a: "10", b: ["1", { c: "2" }] });
    expect(() => JSON.stringify(value)).not.toThrow();
  });
});
