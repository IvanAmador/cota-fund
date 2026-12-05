import { describe, expect, it } from "vitest";
import { emptyProgress, isCurrentPreview, readProgress, revokeEvent } from "./roteiro-core";

describe("roteiro: achados da revisão", () => {
  const stored = (value: unknown) => ({ getItem: () => JSON.stringify(value) });

  it("progresso inconsistente é descartado inteiro", () => {
    for (const bad of [
      { step: 6, done: ["create"], message: "", offer: { fund: 0, id: "lixo" } },
      { step: 6, done: ["create"], message: "", offer: { fund: -1, id: "3" } },
      { step: 6, done: ["create"], message: "", offer: null },
      { step: 6, done: ["accept"], message: "" },
      { step: 6, done: ["inexistente"], message: "" },
    ]) expect(readProgress(stored(bad), 6)).toEqual(emptyProgress(6));
    const good = { step: 6, done: ["create"], message: "", offer: { fund: 0, id: "3" } };
    expect(readProgress(stored(good), 6)).toEqual(good);
  });

  it("prévia de outra cena não vale para a atual", () => {
    expect(isCurrentPreview("0:a:b:1", "0:a:b:1")).toBe(true);
    expect(isCurrentPreview("0:a:b:1", "0:a:c:1")).toBe(false);
    expect(isCurrentPreview("0:a:b:1", undefined)).toBe(false);
  });

  it("revogação só conclui o passo com recusa registrada e aprovação restaurada", () => {
    expect(revokeEvent(7, true, true, "x")).toEqual({ step: 7, name: "revoke-done" });
    expect(revokeEvent(7, true, false, "x")).toMatchObject({ step: 7, name: "failed", message: expect.stringContaining("Aprovar de novo") });
    expect(revokeEvent(7, false, true, "sem recusa")).toEqual({ step: 7, name: "failed", message: "sem recusa" });
  });
});
