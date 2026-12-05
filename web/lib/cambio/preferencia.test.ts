import { expect, it } from "vitest";
import { lerMoeda, salvarMoeda } from "./preferencia";
it("tolera armazenamento bloqueado e valores inválidos", () => {
  expect(lerMoeda({ getItem: () => { throw new Error(); } })).toBe("tUSD");
  expect(lerMoeda({ getItem: () => "lixo" })).toBe("tUSD");
  expect(lerMoeda({ getItem: () => "BRL" })).toBe("BRL");
  expect(() => salvarMoeda("BRL", { setItem: () => { throw new Error(); } })).not.toThrow();
});
