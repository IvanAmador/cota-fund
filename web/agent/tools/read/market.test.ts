import { describe, expect, it, vi } from "vitest";
import { analyzeOfferTool, listOffersTool, premiumBps } from "./market";
import type { ReadDeps } from "./deps";

vi.mock("@/lib/contracts/clients", () => ({ fundAddress: () => "0x0000000000000000000000000000000000000001" }));
const maker = "0x0000000000000000000000000000000000000001" as const;
const taker = "0x0000000000000000000000000000000000000002" as const;
const order = { id: 1n, fund: maker, maker, side: 0, qty: 1n, price: 20140000n, expiresAt: 2000000000n, status: 0, refusal: null, proofHash: null };
function deps(): ReadDeps {
  const snapshot = { orders: [order], nav: { usd6: 20140000n, timestamp: 1, fresh: true, source: 1 }, bandBps: 1000n, spreadBps: 10, penaltyBps: 5, penaltyAgeSecs: 600n, paused: false, scanned: 1, asOf: Date.now() };
  return { catalog: async () => [{ index: 0, symbol: "F", name: "Fundo" }], wallet: vi.fn(), fundPublic: vi.fn(), preview: vi.fn().mockResolvedValue([]), market: vi.fn().mockResolvedValue(snapshot), freshMarket: vi.fn(), openOrdersOf: vi.fn(), allowances: vi.fn(), blockTime: vi.fn(), marketPublic: vi.fn().mockResolvedValue(snapshot), marketPaused: vi.fn().mockResolvedValue(false), order: vi.fn().mockResolvedValue(order), quote: vi.fn().mockResolvedValue({ gross: 1n, spread: 0n, penalty: 0n, buyerPays: 1n, sellerReceives: 1n, treasuryAmount: 0n }), requirements: vi.fn().mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 1n, buyerBalance: 1n, buyerAllowance: 1n }), shareBalance: vi.fn().mockResolvedValue(1n) };
}
describe("mercado", () => {
  it("calcula prêmio truncado e rejeita NAV zero", () => {
    expect(premiumBps(20400000n, 20140000n)).toBe(129);
    expect(premiumBps(20139999n, 20140000n)).toBe(0);
    expect(premiumBps(20000000n, 20140000n)).toBe(-69);
    expect(() => premiumBps(1n, 0n)).toThrow();
  });
  it("lista abertas e informa recusa histórica", async () => {
    const d = deps(); const snapshot = await d.market!(0);
    snapshot.orders = [{ ...order, refusal: { code: 7, data: 0n } }, { ...order, id: 2n, status: 1 }];
    const result = await listOffersTool(d, { address: maker.toUpperCase().replace("0X", "0x") }, { fundIndex: 0 });
    expect(result).toMatchObject({ status: "ok", total: 1, offers: [{ state: "Aberta", makerIsYou: true, lastRefusal: { code: 7 } }] });
    expect(() => JSON.stringify(result)).not.toThrow();
  });
  it("sanitiza falhas e valida entrada", async () => {
    const d = deps(); d.market = vi.fn().mockRejectedValue(new Error("sk-test-SEGREDO"));
    expect(await listOffersTool(d, {}, { fundIndex: 0 })).toEqual({ status: "unverified", message: "Não foi possível verificar." });
    expect(await analyzeOfferTool(d, {}, { fundIndex: 0, id: "0" })).toEqual({ status: "unverified", message: "Entrada inválida." });
  });
  it("avalia a ordem por id e devolve dados serializáveis", async () => {
    const d = deps(); const result = await analyzeOfferTool(d, { address: taker }, { fundIndex: 0, id: "1" });
    expect(result).toMatchObject({ status: "ok", wouldSettle: true, quoteFor: taker });
    expect(d.order).toHaveBeenCalledWith(1n);
    expect(() => JSON.stringify(result)).not.toThrow();
  });
  it("preserva a ordem das recusas e não avalia as seguintes", async () => {
    const d = deps();
    d.order = vi.fn().mockResolvedValue({ ...order, expiresAt: 1n });
    const result = await analyzeOfferTool(d, { address: maker }, { fundIndex: 0, id: "1" });
    expect(result).toMatchObject({ status: "ok", firstRefusal: { key: "MAKER" } });
    if (result.status === "ok") { expect(result.checks[0].state).toBe("falhou"); expect(result.checks.slice(1).every((check) => check.state === "nao_avaliado")).toBe(true); }
  });
  it("não inventa cotação sem carteira", async () => {
    const d = deps();
    expect(await analyzeOfferTool(d, {}, { fundIndex: 0, id: "1" })).toMatchObject({ status: "ok", yourRole: "sem carteira", quote: null, quoteFor: null, wouldSettle: null });
    expect(d.quote).not.toHaveBeenCalled();
  });
  it("informa o limite da janela e limita a saída", async () => {
    const d = deps(); const snapshot = await d.market!(0);
    snapshot.scanned = 50;
    snapshot.orders = Array.from({ length: 12 }, (_, i) => ({ ...order, id: BigInt(i + 1) }));
    expect(await listOffersTool(d, {}, { fundIndex: 0 })).toMatchObject({ status: "ok", total: 12, truncated: true, limitNote: "possível existirem ofertas mais antigas fora da janela", offers: expect.arrayContaining([expect.objectContaining({ id: "1" })]) });
  });
  it("aplica a fronteira de expiração e filtra estados", async () => {
    vi.useFakeTimers(); vi.setSystemTime(1_900_000_000_000);
    try {
      const d = deps(); const snapshot = await d.market(0);
      snapshot.orders = [{ ...order, expiresAt: 1900000000n }, { ...order, id: 2n, expiresAt: 1899999999n }, { ...order, id: 3n, status: 1 }, { ...order, id: 4n, status: 2 }, { ...order, id: 5n, status: 3 }];
      const first = await listOffersTool(d, {}, { fundIndex: 0 });
      expect(first).toMatchObject({ status: "ok", total: 1, offers: [{ id: "1", state: "Aberta" }] });
      vi.advanceTimersByTime(1000);
      expect(await listOffersTool(d, {}, { fundIndex: 0 })).toMatchObject({ status: "ok", total: 0, offers: [] });
    } finally { vi.useRealTimers(); }
  });
  it.each([{ contractCount: 49, note: null }, { contractCount: 50, note: "possível existirem ofertas mais antigas fora da janela" }, { contractCount: 65, note: "possível existirem ofertas mais antigas fora da janela" }])("informa a janela quando o contrato tem $contractCount ordens", async ({ contractCount, note }) => {
    const d = deps(); const snapshot = await d.market(0);
    const contractOrders = Array.from({ length: contractCount }, (_, i) => ({ ...order, id: BigInt(i + 1) }));
    snapshot.orders = contractOrders.slice(-50); snapshot.scanned = snapshot.orders.length;
    expect(await listOffersTool(d, {}, { fundIndex: 0 })).toMatchObject({ status: "ok", scanned: Math.min(contractCount, 50), total: Math.min(contractCount, 50), limitNote: note });
  });
  it("ordena vendas e compras por preço e filtra o lado", async () => {
    const d = deps(); const snapshot = await d.market(0);
    snapshot.orders = [
      { ...order, id: 1n, price: 21000000n }, { ...order, id: 2n, price: 20000000n },
      { ...order, id: 3n, side: 1, price: 20000000n }, { ...order, id: 4n, side: 1, price: 21000000n },
    ];
    const sales = await listOffersTool(d, {}, { fundIndex: 0, side: "venda" });
    const buys = await listOffersTool(d, {}, { fundIndex: 0, side: "compra" });
    expect(sales.status === "ok" && sales.offers.map((o) => o.id)).toEqual(["2", "1"]);
    expect(buys.status === "ok" && buys.offers.map((o) => o.id)).toEqual(["4", "3"]);
  });
  it("reserva cinco posições por lado sem filtro e informa truncamento", async () => {
    const d = deps(); const snapshot = await d.market(0);
    snapshot.orders = [...Array.from({ length: 12 }, (_, i) => ({ ...order, id: BigInt(i + 1), price: BigInt(20140000 + 11 - i) })), ...Array.from({ length: 3 }, (_, i) => ({ ...order, id: BigInt(i + 13), side: 1, price: BigInt(20140000 + i) }))];
    const result = await listOffersTool(d, {}, { fundIndex: 0 });
    expect(result).toMatchObject({ status: "ok", total: 15, truncated: true });
    if (result.status === "ok") expect(result.offers.map((o) => o.id)).toEqual(["12", "11", "10", "9", "8", "15", "14", "13"]);
  });
  it("reconhece criador independentemente de maiúsculas e não atribui criador sem carteira", async () => {
    const d = deps(); const snapshot = await d.market(0);
    snapshot.orders = [{ ...order, maker: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd" }];
    expect(await listOffersTool(d, { address: "0xABCDEFABCDEFABCDEFABCDEFABCDEFABCDEFABCD" }, { fundIndex: 0 })).toMatchObject({ offers: [{ makerIsYou: true }] });
    expect(await listOffersTool(d, {}, { fundIndex: 0 })).toMatchObject({ offers: [{ makerIsYou: false }] });
  });
  it("rejeita fundo fora do catálogo e mostra fundo pausado", async () => {
    const d = deps(); const snapshot = await d.market(0); snapshot.paused = true;
    expect(await listOffersTool(d, {}, { fundIndex: 9 })).toEqual({ status: "unverified", message: "Entrada inválida." });
    expect(await listOffersTool(d, {}, { fundIndex: 0 })).toMatchObject({ status: "ok", asOf: expect.any(Number), reference: { paused: true } });
  });
  it("encerra a listagem após oito segundos", async () => {
    vi.useFakeTimers();
    try {
      const d = deps(); d.market = vi.fn().mockReturnValue(new Promise(() => {}));
      const result = listOffersTool(d, {}, { fundIndex: 0 });
      await vi.advanceTimersByTimeAsync(7999);
      let settled = false; void result.then(() => { settled = true; });
      await Promise.resolve(); expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toEqual({ status: "unverified", message: "Não foi possível verificar." });
    } finally { vi.useRealTimers(); }
  });
});
