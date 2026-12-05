import { expect, it, vi } from "vitest";
import { carregarCesta, iconesDaCesta, lembrarCesta } from "./cestas";

const eth = "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1";

it("lembra apenas cestas lidas, inclusive feeds desconhecidos", () => {
  expect(iconesDaCesta(99)).toEqual([]);
  lembrarCesta(99, [eth, "0x0000000000000000000000000000000000000001"]);
  expect(iconesDaCesta(99)).toEqual(["eth", "placeholder"]);
});

it("lê a cesta que falta uma única vez, mesmo com pedidos simultâneos", async () => {
  const ler = vi.fn(async () => [eth]);
  const [a, b] = await Promise.all([carregarCesta(41, ler), carregarCesta(41, ler)]);
  expect(a).toEqual(["eth"]);
  expect(b).toEqual(["eth"]);
  expect(await carregarCesta(41, ler)).toEqual(["eth"]);
  expect(ler).toHaveBeenCalledTimes(1);
});

it("não guarda falha e permite nova tentativa", async () => {
  const ler = vi.fn(async (): Promise<string[]> => { throw new Error("rede"); });
  await expect(carregarCesta(42, ler)).rejects.toThrow("rede");
  expect(iconesDaCesta(42)).toEqual([]);
  expect(await carregarCesta(42, async () => [eth])).toEqual(["eth"]);
});
