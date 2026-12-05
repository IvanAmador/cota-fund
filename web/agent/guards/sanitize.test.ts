import { describe, expect, it } from "vitest";
import { sanitizeText } from "@/agent/guards/sanitize";

describe("sanitizeText", () => {
  it("remove controles e caracteres invisíveis, normaliza espaços e preserva acentos e quebras", () => {
    expect(sanitizeText("  Olá\u200b\u0000  mundo\u001f\n ação  ", 100)).toBe("Olá mundo\n ação");
  });
  it("limita o comprimento", () => expect(sanitizeText("ação longa", 4)).toBe("ação"));
});
