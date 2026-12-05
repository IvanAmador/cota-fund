import { expect, it } from "vitest";
import { validarDatas } from "./datas";
import { permitir } from "./limite";
it("valida datas e remove duplicatas", () => {
  expect(validarDatas("2026-11-30,2026-12-02,2026-11-30", "2026-12-03")).toEqual(["2026-11-30", "2026-12-02"]);
  for (const raw of [null, "", Array(32).fill("2026-11-30").join(","), "2026-02-30", "2026-10-31", "2026-12-04", "abc"]) expect(validarDatas(raw, "2026-12-03")).toBeNull();
});
it("limita pedidos por cliente", () => {
  for (let i = 0; i < 20; i++) expect(permitir("teste", 1000)).toBe(true);
  expect(permitir("teste", 1000)).toBe(false);
  expect(permitir("teste", 61000)).toBe(true);
});
