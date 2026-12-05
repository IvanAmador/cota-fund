import { describe, expect, it, vi } from "vitest";
import { testReadDeps } from "../read/test-deps";
import { planAccept, planBuy, planCancel, planSell, proposeBuyTool, proposeCancelTool, proposeSellTool } from "./market";
import { CODES, explain } from "@/lib/explain";
import { offerApprovalPlan } from "@/lib/market-allowance";

vi.mock("@/lib/contracts/clients", () => ({ fundAddress: (index: number) => index === 0 ? fund : otherFund }));
const fund = "0x0000000000000000000000000000000000000001" as const;
const otherFund = "0x0000000000000000000000000000000000000002" as const;
const maker = "0x0000000000000000000000000000000000000003" as const;
const ctx = { route: "/", address: maker };
const sell = { fundIndex: 0, quantity: "4", price: "mercado", validity: "24h" };
const order = { id: 1n, fund, maker, side: 0, qty: 5n, price: 20_140_000n, expiresAt: 100n, status: 0, refusal: null, proofHash: null };
const snapshot = { orders: [], nav: { usd6: 20_140_000n, timestamp: 1, fresh: true, source: 1 }, bandBps: 1000n, spreadBps: 10, penaltyBps: 5, penaltyAgeSecs: 600n, paused: false, scanned: 0, asOf: 1 };
function deps() {
  return testReadDeps({ catalog: vi.fn().mockResolvedValue([{ index: 0, symbol: "F", name: "Fundo" }, { index: 1, symbol: "G", name: "Outro" }]), wallet: vi.fn().mockResolvedValue({ released: 10n }), marketPaused: vi.fn().mockResolvedValue(false), freshMarket: vi.fn().mockResolvedValue(snapshot), openOrdersOf: vi.fn().mockResolvedValue([]), allowances: vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 0n, usdBalance: 0n }), blockTime: vi.fn().mockResolvedValue(100), order: vi.fn().mockResolvedValue(order) });
}
const rejected = (reason: string) => ({ status: "rejected", reason });

describe("planejamento de aceite", () => {
  const input = { fundIndex: 0, id: "1" };
  function acceptDeps() {
    const d = deps();
    d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund });
    d.quote = vi.fn().mockResolvedValue({ gross: 100n, spread: 1n, penalty: 0n, buyerPays: 101n, sellerReceives: 100n, treasuryAmount: 1n });
    d.shareBalance = vi.fn().mockResolvedValue(5n);
    d.preview = vi.fn().mockResolvedValue([]);
    d.requirements = vi.fn().mockResolvedValue({ seller: otherFund, buyer: maker, shareAllowance: 5n, buyerBalance: 101n, buyerAllowance: 101n });
    return d;
  }
  it("usa limites da cotação e soma compras abertas inclusive de outro fundo", async () => {
    const d = acceptDeps();
    d.openOrdersOf = vi.fn().mockResolvedValue([{ ...order, side: 1, fund: otherFund, qty: 1n, price: 10n }]);
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 101n, usdBalance: 101n });
    const result = await planAccept(d, ctx, input);
    expect(result).toMatchObject({ status: "proposal", intent: { steps: [{ action: "usdApprove", args: { amount: "112" } }, { action: "accept", args: { id: "1", maxBuyerPays: "101", minSellerReceives: "100" } }] } });
  });
  it("soma vendas abertas do vendedor antes de aprovar cotas", async () => {
    const d = acceptDeps(); d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund, side: 1 });
    d.requirements = vi.fn().mockResolvedValue({ seller: maker, buyer: otherFund, shareAllowance: 0n, buyerBalance: 101n, buyerAllowance: 101n });
    d.openOrdersOf = vi.fn().mockResolvedValue([order]);
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 5n, usdAllowance: 0n, usdBalance: 0n });
    expect(await planAccept(d, ctx, input)).toMatchObject({ intent: { steps: [{ action: "fundApprove", args: { amount: "10" } }, { action: "accept" }] } });
  });
  it("rejeita allowance insuficiente do criador nos dois lados", async () => {
    const d = acceptDeps();
    d.requirements = vi.fn().mockResolvedValue({ seller: otherFund, buyer: maker, shareAllowance: 0n, buyerBalance: 101n, buyerAllowance: 0n });
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.SHARES_ALLOWANCE, 0n).mensagem));
    d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund, side: 1 });
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.FUNDS_ALLOWANCE, 0n).mensagem));
  });
  it("rejeita entradas inválidas e o criador", async () => {
    const d = acceptDeps();
    expect(await planAccept(d, ctx, { ...input, extra: true })).toEqual(rejected("Entrada inválida."));
    expect(await planAccept(d, ctx, { ...input, id: "0" })).toEqual(rejected("Entrada inválida."));
    d.order = vi.fn().mockResolvedValue(order);
    expect(await planAccept(d, ctx, input)).toEqual(rejected("Quem criou a oferta não pode aceitá-la."));
  });
  it("usa o horário do bloco para expiração", async () => {
    const d = acceptDeps(); expect((await planAccept(d, ctx, input)).status).toBe("proposal");
    d.blockTime = vi.fn().mockResolvedValue(101);
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.OFFER_EXPIRED, 0n).mensagem));
  });
  it("rejeita pausa, NAV velho, preço fora da banda e carência", async () => {
    const d = acceptDeps(); d.marketPaused = vi.fn().mockResolvedValue(true);
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.PAUSED, 0n).mensagem));
    d.marketPaused = vi.fn().mockResolvedValue(false); d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, fresh: false } });
    expect(await planAccept(d, ctx, input)).toEqual(rejected("NAV desatualizado; peça ao operador para renovar o NAV (tela do Oráculo) e tente de novo."));
    d.freshMarket = vi.fn().mockResolvedValue(snapshot); d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund, price: 1n });
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.PRICE_OUT_OF_BAND, snapshot.nav.usd6, { bandBps: snapshot.bandBps }).mensagem));
    d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund }); d.preview = vi.fn().mockResolvedValue([{ code: CODES.GRACE_PERIOD, data: 10n }]);
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.GRACE_PERIOD, 10n).mensagem));
  });
  it("rejeita oferta fechada e saldos insuficientes", async () => {
    const d = acceptDeps(); d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund, status: 1 });
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.OFFER_NOT_OPEN).mensagem));
    d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund }); d.shareBalance = vi.fn().mockResolvedValue(4n);
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.INSUFFICIENT_SHARES, 4n).mensagem));
    d.shareBalance = vi.fn().mockResolvedValue(5n); d.requirements = vi.fn().mockResolvedValue({ seller: otherFund, buyer: maker, shareAllowance: 5n, buyerBalance: 100n, buyerAllowance: 0n });
    expect(await planAccept(d, ctx, input)).toEqual(rejected(explain(CODES.INSUFFICIENT_FUNDS, 100n).mensagem));
  });
  it("conserva limites originais e rejeita piora da cotação", async () => {
    const d = acceptDeps(); const original = { maxBuyerPays: 102n, minSellerReceives: 99n };
    expect(await planAccept(d, ctx, input, { original })).toMatchObject({ intent: { steps: expect.arrayContaining([{ action: "accept", id: "accept", label: "Aceitar oferta", args: { id: "1", maxBuyerPays: "102", minSellerReceives: "99" } }]) } });
    expect(await planAccept(d, ctx, input, { original: { maxBuyerPays: 100n, minSellerReceives: 99n } })).toEqual(rejected("A cotação mudou; peça de novo."));
    expect(await planAccept(d, ctx, input, { original: { maxBuyerPays: 102n, minSellerReceives: 101n } })).toEqual(rejected("A cotação mudou; peça de novo."));
  });
});

describe("planejamento de compra", () => {
  it("arredonda o spread e soma compras abertas de fundos diferentes", async () => {
    const d = deps();
    d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, usd6: 1_000_001n }, spreadBps: 100 });
    const open = [{ ...order, side: 1, qty: 1n, price: 1n }, { ...order, side: 1, fund: otherFund, qty: 1n, price: 1n }];
    d.openOrdersOf = vi.fn().mockResolvedValue(open);
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 1_010_002n, usdBalance: 1_010_002n });
    const input = { ...sell, quantity: "1" };
    const result = await proposeBuyTool(d, ctx, input);
    if (result.status !== "proposal") throw new Error("proposta esperada");
    expect(result.intent.steps.map(s => s.action)).toEqual(["usdApprove", "createBuy"]);
    expect(result.intent.steps[0].args.amount).toBe("1010006");
    expect(result.intent.summary).toMatchObject({ buyerPaysUsd6: "1010002", approvalAmount: "1010006", approvalToken: "tUSD" });
    expect(offerApprovalPlan({ side: "buy", fund, qty: 1n, price: 1_000_001n, open, spreadBps: 100, allowance: 1_010_002n, nowSec: 100 }).required).toBe(1_010_006n);
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 1_010_006n, usdBalance: 1_010_002n });
    expect((await planBuy(d, ctx, input))).toMatchObject({ intent: { steps: [{ action: "createBuy" }] } });
  });
  it("valida saldo, NAV, banda, desvio negativo e preço fixo", async () => {
    const d = deps();
    expect(await planBuy(d, ctx, sell)).toEqual(rejected("Saldo de tUSD insuficiente para esta oferta."));
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 0n, usdBalance: 1_000_000_000n });
    d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, fresh: false } });
    expect(await planBuy(d, ctx, sell)).toEqual(rejected("NAV desatualizado; peça ao operador para renovar o NAV (tela do Oráculo) e tente de novo."));
    d.freshMarket = vi.fn().mockResolvedValue(snapshot);
    expect(await planBuy(d, ctx, { ...sell, price: { deviationBps: 1001 } })).toEqual(rejected("Preço fora da banda permitida."));
    expect(await planBuy(d, ctx, { ...sell, price: { deviationBps: -200 } })).toMatchObject({ intent: { summary: { priceUsd6: "19737200", premiumBps: -200 } } });
    expect(await planBuy(d, ctx, sell, { fixedPrice: 20_542_800n })).toMatchObject({ intent: { summary: { priceUsd6: "20542800" } } });
    expect(await planBuy(d, ctx, sell, { fixedPrice: 30_000_000n })).toEqual(rejected("Preço fora da banda permitida."));
  });
  it("usa o mesmo cálculo de autorização da venda", async () => {
    const d = deps(); d.openOrdersOf = vi.fn().mockResolvedValue([order]);
    const result = await planSell(d, ctx, sell);
    if (result.status !== "proposal") throw new Error("proposta esperada");
    expect(result.intent.steps[0].args.amount).toBe(String(offerApprovalPlan({ side: "sell", fund, qty: 4n, price: 20_140_000n, open: [order], spreadBps: 10, allowance: 0n, nowSec: 100 }).required));
  });
});

describe("planejamento de venda", () => {
  it("planeja aprovação exata e venda, serializadas", async () => {
    const result = await proposeSellTool(deps(), ctx, sell);
    expect(result.status).toBe("proposal");
    if (result.status !== "proposal") return;
    expect(result.intent.steps.map(s => s.action)).toEqual(["fundApprove", "createSell"]);
    expect(result.intent.steps[0].args).toEqual({ amount: "4" });
    expect(result.intent.steps[1].args).toEqual({ qty: "4", price: "20140000", validitySecs: "86400" });
    expect(result.intent.summary).toMatchObject({ symbol: "F", navUsd6: "20140000", quantity: "4", priceUsd6: "20140000", premiumBps: 0, validity: "24h", approvalAmount: "4", approvalToken: "cotas" });
    expect(() => JSON.stringify(result)).not.toThrow();
  });
  it("soma ofertas abertas e dispensa aprovação quando allowance cobre exatamente", async () => {
    const d = deps(); d.openOrdersOf = vi.fn().mockResolvedValue([order, { ...order, id: 2n, qty: 3n }, { ...order, id: 3n, qty: 99n, expiresAt: 99n }]);
    const result = await planSell(d, ctx, sell);
    if (result.status !== "proposal") throw new Error("proposta esperada");
    expect(result.intent.steps[0].args.amount).toBe("12");
    expect(result.intent.summary.approvalAmount).toBe("12");
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 12n, usdAllowance: 0n, usdBalance: 0n });
    const covered = await planSell(d, ctx, sell);
    if (covered.status !== "proposal") throw new Error("proposta esperada");
    expect(covered.intent.steps.map(s => s.action)).toEqual(["createSell"]);
  });
  it("valida quantidade, fundo, entrada e carteira", async () => {
    expect(await planSell(deps(), ctx, { ...sell, quantity: "11" })).toEqual(rejected("Quantidade maior que o saldo liberado; as demais cotas podem estar em carência."));
    expect(await planSell(deps(), ctx, { ...sell, quantity: "0" })).toEqual(rejected("Quantidade inválida."));
    expect(await planSell(deps(), ctx, { ...sell, fundIndex: 9 })).toEqual(rejected("Fundo inválido."));
    expect(await planSell(deps(), ctx, { ...sell, extra: 1 })).toEqual(rejected("Entrada inválida."));
    expect(await planSell(deps(), ctx, { ...sell, price: { deviationBps: 5001 } })).toEqual(rejected("Entrada inválida."));
    expect(await planSell(deps(), { route: "/" }, sell)).toEqual(rejected("Informe a carteira ativa."));
  });
  it("rejeita pausa, NAV velho e preço fora da banda", async () => {
    const d = deps(); d.marketPaused = vi.fn().mockResolvedValue(true);
    expect(await planSell(d, ctx, sell)).toEqual(rejected("Fundo pausado no mercado."));
    d.marketPaused = vi.fn().mockResolvedValue(false); d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, fresh: false } });
    expect(await planSell(d, ctx, sell)).toEqual(rejected("NAV desatualizado; peça ao operador para renovar o NAV (tela do Oráculo) e tente de novo."));
    d.freshMarket = vi.fn().mockResolvedValue(snapshot);
    expect(await planSell(d, ctx, { ...sell, price: { deviationBps: 1001 } })).toEqual(rejected("Preço fora da banda permitida."));
    expect(await planSell(d, ctx, sell, { fixedPrice: 30_000_000n })).toEqual(rejected("Preço fora da banda permitida."));
    expect(await planSell(d, ctx, sell, { fixedPrice: 20_542_800n })).toMatchObject({ intent: { summary: { priceUsd6: "20542800", premiumBps: 200 } } });
  });
  it("limita ofertas e não divulga falhas de leitura", async () => {
    const d = deps(); d.openOrdersOf = vi.fn().mockResolvedValue(Array.from({ length: 201 }, () => order));
    expect(await planSell(d, ctx, sell)).toEqual(rejected("Você tem ofertas demais abertas; cancele algumas ou use a tela /mercado."));
    d.catalog = vi.fn().mockRejectedValue(new Error("sk-test-SEGREDO"));
    expect(await planSell(d, ctx, sell)).toEqual(rejected("Não foi possível verificar."));
  });
});

describe("planejamento de cancelamento", () => {
  it("permite cancelar no limite sem consultar NAV ou pausa", async () => {
    const d = deps(); d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, fresh: false } }); d.marketPaused = vi.fn().mockResolvedValue(true);
    const result = await proposeCancelTool(d, ctx, { fundIndex: 0, id: "1" });
    expect(result).toMatchObject({ status: "proposal", intent: { op: "cancel", steps: [{ action: "cancel", args: { id: "1" } }], summary: { orderId: "1" } } });
    expect(d.freshMarket).not.toHaveBeenCalled(); expect(d.marketPaused).not.toHaveBeenCalled();
    d.blockTime = vi.fn().mockResolvedValue(101);
    expect(await planCancel(d, ctx, { fundIndex: 0, id: "1" })).toEqual(rejected("A oferta não está aberta."));
  });
  it("valida propriedade, fundo, existência, status e schema", async () => {
    const d = deps();
    d.order = vi.fn().mockResolvedValue({ ...order, maker: otherFund });
    expect(await planCancel(d, ctx, { fundIndex: 0, id: "1" })).toEqual(rejected("Só o criador pode cancelar esta oferta."));
    d.order = vi.fn().mockResolvedValue({ ...order, fund: otherFund });
    expect(await planCancel(d, ctx, { fundIndex: 0, id: "1" })).toEqual(rejected("Oferta não encontrada."));
    d.order = vi.fn().mockResolvedValue(null);
    expect(await planCancel(d, ctx, { fundIndex: 0, id: "1" })).toEqual(rejected("Oferta não encontrada."));
    for (const status of [1, 2]) { d.order = vi.fn().mockResolvedValue({ ...order, status }); expect(await planCancel(d, ctx, { fundIndex: 0, id: "1" })).toEqual(rejected("A oferta não está aberta.")); }
    expect(await planCancel(d, ctx, { fundIndex: 0, id: "0" })).toEqual(rejected("Entrada inválida."));
    expect(await planCancel(d, ctx, { fundIndex: 0, id: "1", extra: true })).toEqual(rejected("Entrada inválida."));
    expect(await planCancel(d, { route: "/" }, { fundIndex: 0, id: "1" })).toEqual(rejected("Informe a carteira ativa."));
  });
});
