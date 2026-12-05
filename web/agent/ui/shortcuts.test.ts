import { describe, expect, it } from "vitest";
import { shortcutAction } from "./shortcuts";

describe("atalhos do assistente", () => {
  const base = { key: "", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, open: true, busy: false, maximized: false, outsideInput: false };
  it("abre globalmente e não captura outros atalhos em campos externos", () => {
    expect(shortcutAction({ ...base, key: "k", ctrlKey: true, outsideInput: true })).toBe("toggle");
    expect(shortcutAction({ ...base, key: "m", metaKey: true, shiftKey: true, outsideInput: true })).toBeNull();
  });
  it("prioriza parar, restaurar e fechar no Escape", () => {
    expect(shortcutAction({ ...base, key: "Escape", busy: true, maximized: true })).toBe("stop");
    expect(shortcutAction({ ...base, key: "Escape", maximized: true })).toBe("restore");
    expect(shortcutAction({ ...base, key: "Escape" })).toBe("close");
  });
  it("reconhece limpar e maximizar apenas aberto", () => {
    expect(shortcutAction({ ...base, key: "L", ctrlKey: true, shiftKey: true })).toBe("clear");
    expect(shortcutAction({ ...base, key: "M", metaKey: true, shiftKey: true })).toBe("maximize");
    expect(shortcutAction({ ...base, key: "M", metaKey: true, shiftKey: true, open: false })).toBeNull();
  });
});
