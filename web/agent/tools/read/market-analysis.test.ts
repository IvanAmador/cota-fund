import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CODES, explain } from "@/lib/explain";
import type { MarketOrder } from "@/lib/contracts/market";
import { analyzeOfferTool, evaluateAcceptance } from "./market";
import { testReadDeps } from "./test-deps";

vi.mock("@/lib/contracts/clients", () => ({ fundAddress: () => "0x0000000000000000000000000000000000000001" }));
const fund = "0x0000000000000000000000000000000000000001" as const;
const maker = "0x0000000000000000000000000000000000000002" as const;
const taker = "0x0000000000000000000000000000000000000003" as const;
const other = "0x0000000000000000000000000000000000000004" as const;
const order: MarketOrder = { id: 1n, fund, maker, side: 0, qty: 10n, price: 100n, expiresAt: 1900000100n, status: 0, refusal: null, proofHash: null };
const snapshot = () => ({ orders: [order], nav: { usd6: 100n, timestamp: 1900000000, fresh: true, source: 1 }, bandBps: 1000n, spreadBps: 1, penaltyBps: 5, penaltyAgeSecs: 600n, scanned: 1, asOf: 1900000000000 });
function fixture() {
  const market = snapshot();
  const d = testReadDeps({ catalog: vi.fn().mockResolvedValue([{ index: 0, symbol: "F", name: "Fundo" }]), marketPublic: vi.fn().mockResolvedValue(market), marketPaused: vi.fn().mockResolvedValue(false), order: vi.fn().mockResolvedValue(order), quote: vi.fn().mockResolvedValue({ gross: 10n, spread: 1n, penalty: 0n, buyerPays: 11n, sellerReceives: 10n, treasuryAmount: 1n }), requirements: vi.fn().mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 10n, buyerBalance: 11n, buyerAllowance: 11n }), shareBalance: vi.fn().mockResolvedValue(10n), preview: vi.fn().mockResolvedValue([]) });
  return { d, market };
}
const args = { fundIndex: 0, id: "1" };
const keys = ["MAKER", "OFFER_NOT_OPEN", "OFFER_EXPIRED", "PAUSED", "ORACLE_STALE", "PRICE_OUT_OF_BAND", "INSUFFICIENT_SHARES", "COMPLIANCE", "SHARES_ALLOWANCE", "INSUFFICIENT_FUNDS", "FUNDS_ALLOWANCE"];
describe("análise de oferta", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1900000000000); });
  afterEach(() => vi.useRealTimers());
  it("ao presumir allowances ainda verifica saldo posterior", () => {
    const result = evaluateAcceptance({ order, market: snapshot(), makerIsYou: false, now: 1900000000, paused: false, quote: { gross: 10n, spread: 1n, penalty: 0n, buyerPays: 11n, sellerReceives: 10n, treasuryAmount: 1n }, balance: 10n, failures: [], requirements: { seller: maker, buyer: taker, shareAllowance: 0n, buyerBalance: 0n, buyerAllowance: 0n } }, { assumeAllowances: true });
    expect(result.firstRefusal?.key).toBe("INSUFFICIENT_FUNDS");
  });
  it("não trata como recusa final quando só falta a autorização de quem aceita", async () => {
    const { d } = fixture(); vi.mocked(d.requirements).mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 10n, buyerBalance: 11n, buyerAllowance: 0n });
    expect(await analyzeOfferTool(d, { address: taker }, args)).toMatchObject({ takerApproval: "tUSD", wouldSettle: false, firstRefusal: { key: "FUNDS_ALLOWANCE" } });
  });
  it("não oferece o atalho quando a autorização que falta é a do criador", async () => {
    const { d } = fixture(); vi.mocked(d.requirements).mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 0n, buyerBalance: 11n, buyerAllowance: 11n });
    const result = await analyzeOfferTool(d, { address: taker }, args);
    expect(result).toMatchObject({ firstRefusal: { key: "SHARES_ALLOWANCE" } });
    expect(result).not.toHaveProperty("takerApproval");
  });
  it("informa a idade real do NAV desatualizado", async () => {
    const { d, market } = fixture(); market.nav.fresh = false; market.nav.timestamp = 1899999955;
    const result = await analyzeOfferTool(d, { address: taker }, args);
    expect(result).toMatchObject({ firstRefusal: { key: "ORACLE_STALE", message: expect.stringContaining("há 45 s") } });
  });
  it("mantém recusa conhecida quando uma leitura posterior falha", async () => {
    const { d } = fixture(); vi.mocked(d.marketPaused).mockResolvedValue(true); vi.mocked(d.quote).mockRejectedValue(new Error("RPC"));
    expect(await analyzeOfferTool(d, { address: taker }, args)).toMatchObject({ firstRefusal: { key: "PAUSED" }, wouldSettle: false });
  });
  it.each(["0", "00", "01", "-1", "1.0", "1e2", "", "1234567890123456789", " 1"])('rejeita ID inválido "%s"', async (id) => {
    const { d } = fixture();
    expect(await analyzeOfferTool(d, { address: taker }, { ...args, id })).toEqual({ status: "unverified", message: "Entrada inválida." });
    expect(d.order).not.toHaveBeenCalled();
  });
  it("rejeita ordem inexistente, erro de leitura e fundo diferente", async () => {
    const { d } = fixture();
    vi.mocked(d.order).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("sk-test-SEGREDO")).mockResolvedValueOnce({ ...order, fund: other });
    expect(await analyzeOfferTool(d, { address: taker }, args)).toEqual({ status: "unverified", message: "Não foi possível verificar." });
    expect(await analyzeOfferTool(d, { address: taker }, args)).toEqual({ status: "unverified", message: "Não foi possível verificar." });
    expect(await analyzeOfferTool(d, { address: taker }, args)).toEqual({ status: "unverified", message: "Entrada inválida." });
  });
  it("analisa por ID mesmo fora das 50 ofertas recentes", async () => {
    const { d, market } = fixture(); market.orders = []; market.scanned = 50;
    expect(await analyzeOfferTool(d, { address: taker }, args)).toMatchObject({ status: "ok", offer: { id: "1", lastRefusal: null }, wouldSettle: true });
    expect(d.order).toHaveBeenCalledWith(1n);
  });
  it("aceita ID de 18 dígitos", async () => {
    const { d } = fixture();
    expect((await analyzeOfferTool(d, { address: taker }, { ...args, id: "999999999999999999" })).status).toBe("ok");
    expect(d.order).toHaveBeenCalledWith(999999999999999999n);
  });
  it.each(keys)("detecta somente a falha %s na ordem contratual", async (key) => {
    const { d, market } = fixture();
    let address: string = taker;
    if (key === "MAKER") address = maker;
    if (key === "OFFER_NOT_OPEN") vi.mocked(d.order).mockResolvedValue({ ...order, status: 1 });
    if (key === "OFFER_EXPIRED") vi.mocked(d.order).mockResolvedValue({ ...order, expiresAt: 1899999999n });
    if (key === "PAUSED") vi.mocked(d.marketPaused).mockResolvedValue(true);
    if (key === "ORACLE_STALE") market.nav.fresh = false;
    if (key === "PRICE_OUT_OF_BAND") vi.mocked(d.order).mockResolvedValue({ ...order, price: 111n });
    if (key === "INSUFFICIENT_SHARES") vi.mocked(d.shareBalance).mockResolvedValue(9n);
    if (key === "COMPLIANCE") vi.mocked(d.preview).mockResolvedValue([{ code: CODES.FROZEN, data: 3n }, { code: CODES.PAUSED, data: 0n }]);
    if (key === "SHARES_ALLOWANCE") vi.mocked(d.requirements).mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 9n, buyerBalance: 11n, buyerAllowance: 11n });
    if (key === "INSUFFICIENT_FUNDS") vi.mocked(d.requirements).mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 10n, buyerBalance: 10n, buyerAllowance: 11n });
    if (key === "FUNDS_ALLOWANCE") vi.mocked(d.requirements).mockResolvedValue({ seller: maker, buyer: taker, shareAllowance: 10n, buyerBalance: 11n, buyerAllowance: 10n });
    const result = await analyzeOfferTool(d, { address }, args);
    expect(result.status).toBe("ok"); if (result.status !== "ok") return;
    const index = keys.indexOf(key);
    expect(result.checks.map((c) => c.key)).toEqual(keys);
    expect(result.firstRefusal?.key).toBe(key);
    expect(result.checks.map((c) => c.state)).toEqual(keys.map((_, i) => i < index ? "ok" : i === index ? "falhou" : "nao_avaliado"));
    expect(result.wouldSettle).toBe(false);
    if (key === "COMPLIANCE") expect(result.firstRefusal?.message).toBe(explain(CODES.FROZEN, 3n).mensagem);
  });
  it("sinaliza a primeira entre falhas simultâneas", async () => {
    const { d } = fixture(); vi.mocked(d.order).mockResolvedValue({ ...order, expiresAt: 1n });
    const result = await analyzeOfferTool(d, { address: maker }, args);
    expect(result.status).toBe("ok"); if (result.status !== "ok") return;
    expect(result.firstRefusal?.key).toBe("MAKER");
    expect(result.checks[0].state).toBe("falhou"); expect(result.checks.slice(1).every((c) => c.state === "nao_avaliado")).toBe(true);
  });
  it.each([{ method: "marketPaused", key: "PAUSED" }, { method: "shareBalance", key: "INSUFFICIENT_SHARES" }, { method: "preview", key: "COMPLIANCE" }, { method: "requirements", key: "SHARES_ALLOWANCE" }] as const)("mantém resultado parcial sem leitura de $method", async ({ method, key }) => {
    const { d } = fixture(); vi.mocked(d[method]).mockRejectedValue(new Error("sk-test-SEGREDO"));
    const result = await analyzeOfferTool(d, { address: taker }, args);
    expect(result.status).toBe("ok"); if (result.status !== "ok") return;
    expect(result.wouldSettle).toBeNull(); expect(result.firstRefusal).toBeNull();
    expect(result.checks.find((c) => c.key === key)?.state).toBe("nao_avaliado");
    expect(JSON.stringify(result)).not.toContain("sk-test-SEGREDO");
  });
  it("retorna true somente com todas as verificações aprovadas e saída serializável", async () => {
    const { d } = fixture(); const result = await analyzeOfferTool(d, { address: taker }, args);
    expect(result).toMatchObject({ status: "ok", asOf: expect.any(Number), yourRole: "comprador", wouldSettle: true, quoteFor: taker });
    if (result.status === "ok") expect(result.checks.every((c) => c.state === "ok")).toBe(true);
    expect(() => JSON.stringify(result)).not.toThrow();
    expect(d.shareBalance).toHaveBeenCalledWith(0, maker);
    expect(d.preview).toHaveBeenCalledWith(0, maker, taker, order.qty);
  });
  it("não declara aceite quando a cotação falha", async () => {
    const { d } = fixture(); vi.mocked(d.quote).mockRejectedValue(new Error("RPC"));
    const result = await analyzeOfferTool(d, { address: taker }, args);
    expect(result).toMatchObject({ status: "ok", quote: null, quoteFor: null, wouldSettle: null });
    if (result.status === "ok") {
      expect(result.checks.find((c) => c.key === "SHARES_ALLOWANCE")?.state).toBe("ok");
      expect(result.checks.find((c) => c.key === "INSUFFICIENT_FUNDS")?.state).toBe("nao_avaliado");
    }
  });
  it("mantém a recusa histórica informativa", async () => {
    const { d, market } = fixture(); market.orders = [{ ...order, refusal: { code: CODES.PAUSED, data: 0n } }];
    expect(await analyzeOfferTool(d, { address: taker }, args)).toMatchObject({ status: "ok", offer: { state: "Aberta", lastRefusal: { code: CODES.PAUSED, name: "PAUSED" } }, firstRefusal: null, wouldSettle: true });
  });
  it("não cota sem carteira", async () => {
    const { d } = fixture();
    expect(await analyzeOfferTool(d, {}, args)).toMatchObject({ status: "ok", yourRole: "sem carteira", quote: null, quoteFor: null, wouldSettle: null });
    expect(d.quote).not.toHaveBeenCalled();
  });
  it("usa o vendedor correto na cotação e no saldo para ordens de compra e venda", async () => {
    const { d } = fixture(); let selected = { ...order, side: 1 }; const ages: Record<string, number> = { [maker]: 1000, [taker]: 100, [other]: 1000 };
    vi.mocked(d.order).mockImplementation(async () => selected);
    vi.mocked(d.quote).mockImplementation(async (_id, address) => {
      const seller = selected.side === 0 ? maker : address;
      const penalty = ages[seller] < 600 ? 5n : 0n;
      return { gross: 10n, spread: 1n, penalty, buyerPays: 11n, sellerReceives: 10n - penalty, treasuryAmount: 1n + penalty };
    });
    const recent = await analyzeOfferTool(d, { address: taker }, args);
    const old = await analyzeOfferTool(d, { address: other }, args);
    expect(recent).toMatchObject({ status: "ok", yourRole: "vendedor", quoteFor: taker, quote: { penaltyUsd6: "5" } });
    expect(old).toMatchObject({ status: "ok", quoteFor: other, quote: { penaltyUsd6: "0" } });
    expect(d.shareBalance).toHaveBeenCalledWith(0, taker); expect(d.preview).toHaveBeenCalledWith(0, taker, maker, 10n);
    selected = { ...order, side: 0 };
    expect(await analyzeOfferTool(d, { address: taker }, args)).toMatchObject({ status: "ok", quoteFor: taker, quote: { penaltyUsd6: "0" } });
    expect(await analyzeOfferTool(d, { address: other }, args)).toMatchObject({ status: "ok", quoteFor: other, quote: { penaltyUsd6: "0" } });
    ages[maker] = 100;
    expect(await analyzeOfferTool(d, { address: taker }, args)).toMatchObject({ status: "ok", quoteFor: taker, quote: { penaltyUsd6: "5" } });
    expect(await analyzeOfferTool(d, { address: other }, args)).toMatchObject({ status: "ok", quoteFor: other, quote: { penaltyUsd6: "5" } });
  });
});
