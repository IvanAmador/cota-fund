import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ICONS, REDE_BASE_SEPOLIA, cestaVisivel } from "./icons";

const arquivo = (src: string) => new URL(`../public${src}`, import.meta.url);
const todos = Object.entries(ICONS);

describe("registro de ícones", () => {
  it.each(todos)("%s existe na pasta", (_chave, def) => {
    expect(def.src.startsWith("/icons/")).toBe(true);
    expect(existsSync(arquivo(def.src))).toBe(true);
  });
  it.each(todos.filter(([, def]) => def.src.endsWith(".svg")))("%s não tem script nem referência externa", (_chave, def) => {
    expect(readFileSync(arquivo(def.src), "utf8")).not.toMatch(/<script|<foreignObject|\son\w+=|(href|src)\s*=\s*["'](?!#)/i);
  });
  it("marca os placeholders", () => {
    expect(todos.filter(([, def]) => def.placeholder).map(([chave]) => chave).sort()).toEqual(["placeholder"]);
  });
  it("limita a cesta e usa placeholder quando vazia", () => {
    expect(cestaVisivel(["eth", "btc", "link", "wsteth", "cbeth"])).toEqual({ chaves: ["eth", "btc", "link", "wsteth"], resto: 1 });
    expect(cestaVisivel([])).toEqual({ chaves: ["placeholder"], resto: 0 });
  });
  it("descreve a Base Sepolia", () => expect(REDE_BASE_SEPOLIA.chainId).toBe(84532));
});
