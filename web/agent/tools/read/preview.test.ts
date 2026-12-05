import { describe, expect, it, vi } from "vitest";
import { CODES, explain } from "@/lib/explain";
import { previewTransferTool } from "./preview";
import type { ReadDeps } from "./deps";
import { testReadDeps } from "./test-deps";

const address = "0x0000000000000000000000000000000000000001" as const;
const args = { fundIndex: 0, from: address, to: address, quantity: "1" };
function deps(failures: { code: number; data: bigint }[] = []): ReadDeps {
  return testReadDeps({ catalog: async () => [{ index: 0, symbol: "ABC", name: "Fundo" }], preview: vi.fn().mockResolvedValue(failures) });
}
describe("previewTransferTool", () => {
  it("permite somente sem falhas", async () => {
    expect(await previewTransferTool(deps(), args)).toMatchObject({ status: "ok", allowed: true, failures: [] });
  });
  it("traduz todas as falhas", async () => {
    const result = await previewTransferTool(deps([{ code: CODES.GRACE_PERIOD, data: 120n }, { code: CODES.PAUSED, data: 0n }]), args);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.allowed).toBe(false);
    expect(result.failures).toHaveLength(2);
    expect(result.failures[0]).toMatchObject({ name: "GRACE_PERIOD", message: explain(CODES.GRACE_PERIOD, 120n).mensagem });
  });
  it("não permite quando RPC falha", async () => {
    const d = deps(); d.preview = vi.fn().mockRejectedValue(new Error("RPC"));
    expect(await previewTransferTool(d, args)).toEqual({ status: "unverified", message: "Não foi possível verificar." });
  });
  it.each(["abc", "0", "-1", "1.5", "1e3", "1000000000000000000"])("recusa quantidade inválida %s", async (quantity) => {
    expect(await previewTransferTool(deps(), { ...args, quantity })).toMatchObject({ status: "unverified", message: "Entrada inválida." });
  });
  it("recusa fundo inexistente", async () => {
    expect(await previewTransferTool(deps(), { ...args, fundIndex: 9 })).toMatchObject({ status: "unverified" });
  });
});
