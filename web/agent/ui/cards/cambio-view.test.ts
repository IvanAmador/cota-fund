import { expect, it } from "vitest";
import { cambioView } from "./cambio-view";
it("usa a data e taxa gravadas, inclusive para conversa restaurada", () => {
  const view = cambioView({ cambio: { taxaE6: "5617300", fonteTs: 1796250607, estado: "desatualizado" } });
  expect(view?.valor("100000000")).toBe("R$ 561,73");
  expect(view?.label).toContain("02/12");
  expect(view?.label).toContain("desatualizado");
});
it("rejeita retratos inválidos antes de usar", () => {
  for (const cambio of [null, {}, { taxaE6: "0", fonteTs: 1, estado: "atual" }, { taxaE6: "5000000", fonteTs: Infinity, estado: "atual" }, { taxaE6: "5000000", fonteTs: 1, estado: "outro" }]) expect(cambioView({ cambio })).toBeNull();
});
