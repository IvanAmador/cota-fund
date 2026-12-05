import { afterEach, describe, expect, it, vi } from "vitest";
import type { MarketIntent } from "@/agent/guards/intent";
import { testReadDeps } from "@/agent/tools/read/test-deps";
import { personaAddress } from "@/lib/personas";
import { explain } from "@/lib/explain";
import { AcceptanceRefusal, executeMarketStep, marketStepKey, nextActionableStep, revalidateMarketStep, simulateMarketStep, simulateAfterApproval } from "./market-steps";
import { reduceProposal, type ProposalState } from "./proposal-machine";

const spies = vi.hoisted(() => ({ send: vi.fn(), renew: vi.fn(), simulate: vi.fn() }));
it("repete apenas allowance após aprovação e limita a duas esperas", async () => {
  const wait = vi.fn().mockResolvedValue(undefined);
  const simulate = vi.fn().mockRejectedValueOnce(new AcceptanceRefusal("curta", "FUNDS_ALLOWANCE")).mockRejectedValueOnce(new AcceptanceRefusal("curta", "SHARES_ALLOWANCE")).mockResolvedValue(undefined);
  await simulateAfterApproval(true, simulate, wait);
  expect(simulate).toHaveBeenCalledTimes(3);
  expect(wait).toHaveBeenCalledTimes(2);
  const other = vi.fn().mockRejectedValue(new AcceptanceRefusal("outra", "COMPLIANCE"));
  await expect(simulateAfterApproval(true, other, wait)).rejects.toThrow("outra");
  expect(other).toHaveBeenCalledTimes(1);
  const short = vi.fn().mockRejectedValue(new AcceptanceRefusal("curta", "FUNDS_ALLOWANCE"));
  await expect(simulateAfterApproval(false, short, wait)).rejects.toThrow("curta");
  expect(short).toHaveBeenCalledTimes(1);
  await expect(simulateAfterApproval(true, short, wait)).rejects.toThrow("curta");
  expect(short).toHaveBeenCalledTimes(4);
});
vi.mock("@/lib/contracts/market", () => ({ sendMarketAction: spies.send }));
vi.mock("@/lib/auto-renew", () => ({ renewSimulatedFeedsIfStale: spies.renew }));
vi.mock("@/lib/contracts/clients", () => ({ fundAddress: () => "0x0000000000000000000000000000000000000001", MARKET: "0x0000000000000000000000000000000000000001", publicClient: () => ({ simulateContract: spies.simulate }) }));
vi.mock("@/agent/tools/read/deps", () => ({ realReadDeps: {} }));

const intent: MarketIntent = { kind: "market", op: "sell", chainId: 1, fundIndex: 0, from: "0x0000000000000000000000000000000000000001", plannedAt: 1, summary: { symbol: "F", navUsd6: "1" }, steps: [{ id: "a", action: "fundApprove", label: "A", args: { amount: "1" } }, { id: "b", action: "createSell", label: "B", args: { quantity: "1" } }] };
it("vincula a chave à conta e a todos os passos", () => {
  const key = marketStepKey(intent, "a", intent.from);
  expect(marketStepKey(intent, "a", "0x0000000000000000000000000000000000000002")).not.toBe(key);
  for (const index of [0, 1]) {
    const steps = intent.steps.map((step, n) => n === index ? { ...step, args: { ...step.args, changed: "2" } } : step);
    expect(marketStepKey({ ...intent, steps }, "a", intent.from)).not.toBe(key);
  }
});

const snapshot = { orders: [], nav: { usd6: 1000000n, timestamp: 1, fresh: true, source: 1 }, bandBps: 1000n, spreadBps: 0, penaltyBps: 0, penaltyAgeSecs: 0n, paused: false, scanned: 0, asOf: 1 };
const sellIntent: MarketIntent = { ...intent, from: personaAddress("A"), summary: { symbol: "F", navUsd6: "1000000", quantity: "4", priceUsd6: "1000000", validity: "24h" }, steps: [{ id: "fundApprove", action: "fundApprove", label: "Aprovar", args: { amount: "4" } }, { id: "createSell", action: "createSell", label: "Vender", args: { qty: "4", price: "1000000", validitySecs: "86400" } }] };
function deps() {
  return testReadDeps({ catalog: vi.fn().mockResolvedValue([{ index: 0, symbol: "F", name: "Fundo" }]), wallet: vi.fn().mockResolvedValue({ released: 10n }), marketPaused: vi.fn().mockResolvedValue(false), market: vi.fn().mockResolvedValue(snapshot), freshMarket: vi.fn().mockResolvedValue(snapshot), openOrdersOf: vi.fn().mockResolvedValue([]), allowances: vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 0n, usdBalance: 0n }), blockTime: vi.fn().mockResolvedValue(100) });
}
afterEach(() => vi.clearAllMocks());
describe("revalidação de passos", () => {
  afterEach(() => { expect(spies.send).not.toHaveBeenCalled(); expect(spies.renew).not.toHaveBeenCalled(); });
  it("conserva limites do aceite quando a cotação melhora e rejeita piora", async () => {
    const d = deps();
    d.order = vi.fn().mockResolvedValue({ id: 1n, fund: "0x0000000000000000000000000000000000000001", maker: "0x0000000000000000000000000000000000000002", side: 0, qty: 4n, price: 1000000n, expiresAt: 200n, status: 0, refusal: null, proofHash: null });
    d.quote = vi.fn().mockResolvedValue({ gross: 100n, spread: 0n, penalty: 0n, buyerPays: 99n, sellerReceives: 101n, treasuryAmount: 0n });
    d.shareBalance = vi.fn().mockResolvedValue(4n); d.preview = vi.fn().mockResolvedValue([]);
    d.requirements = vi.fn().mockResolvedValue({ seller: "0x0000000000000000000000000000000000000002", buyer: sellIntent.from, shareAllowance: 4n, buyerBalance: 200n, buyerAllowance: 0n });
    const accept: MarketIntent = { ...sellIntent, op: "accept", steps: [{ id: "accept", action: "accept", label: "Aceitar oferta", args: { id: "1", maxBuyerPays: "100", minSellerReceives: "100" } }] };
    expect(await revalidateMarketStep(accept, accept.steps[0], d)).toEqual({ ok: true });
    const withApproval: MarketIntent = { ...accept, steps: [{ id: "usdApprove", action: "usdApprove", label: "Aprovar", args: { amount: "99" } }, accept.steps[0]] };
    expect(await revalidateMarketStep(withApproval, withApproval.steps[1], d)).toEqual({ ok: false, message: "A autorização ainda não cobre o aceite.", allowanceShort: true });
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 99n, usdBalance: 200n });
    expect(await revalidateMarketStep(withApproval, withApproval.steps[1], d)).toEqual({ ok: true });
    d.quote = vi.fn().mockResolvedValue({ gross: 100n, spread: 0n, penalty: 0n, buyerPays: 101n, sellerReceives: 101n, treasuryAmount: 0n });
    expect(await revalidateMarketStep(accept, accept.steps[0], d)).toEqual({ ok: false, message: "A cotação mudou; peça de novo." });
  });
  it("revalida compra com preço fixo e dispensa aprovação coberta", async () => {
    const buy: MarketIntent = { ...sellIntent, op: "buy", steps: [{ id: "usdApprove", action: "usdApprove", label: "Aprovar", args: { amount: "4000000" } }, { id: "createBuy", action: "createBuy", label: "Comprar", args: { qty: "4", price: "1000000", validitySecs: "86400" } }] };
    const d = deps(); d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 0n, usdBalance: 4000000n });
    expect(await revalidateMarketStep(buy, buy.steps[1], d)).toEqual({ ok: true });
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 4000000n, usdBalance: 4000000n });
    expect(await revalidateMarketStep(buy, buy.steps[0], d)).toEqual({ ok: true, skip: true, message: "Dispensado: a autorização já cobre as suas ofertas." });
    d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, usd6: 2000000n } });
    expect(await revalidateMarketStep(buy, buy.steps[1], d)).toEqual({ ok: false, message: "O NAV mudou; peça de novo." });
  });
  it("usa o NAV novo mesmo com leitura antiga em cache e rejeita preço fora da banda", async () => {
    const d = deps(); await d.market(0);
    d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, usd6: 2000000n } });
    expect(await revalidateMarketStep(sellIntent, sellIntent.steps[1], d)).toEqual({ ok: false, message: "O NAV mudou; peça de novo." });
    expect(d.freshMarket).toHaveBeenCalled();
  });
  it("rejeita NAV velho e saldo liberado insuficiente", async () => {
    const d = deps(); d.freshMarket = vi.fn().mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, fresh: false } });
    expect(await revalidateMarketStep(sellIntent, sellIntent.steps[1], d)).toEqual({ ok: false, message: "NAV desatualizado; peça ao operador para renovar o NAV (tela do Oráculo) e tente de novo." });
    d.wallet = vi.fn().mockResolvedValue({ released: 3n });
    expect(await revalidateMarketStep(sellIntent, sellIntent.steps[1], d)).toEqual({ ok: false, message: "Quantidade maior que o saldo liberado; as demais cotas podem estar em carência." });
  });
  it("aceita criação igual, dispensa aprovação coberta e rejeita valor diferente", async () => {
    const d = deps();
    expect(await revalidateMarketStep(sellIntent, sellIntent.steps[1], d)).toEqual({ ok: true });
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 4n, usdAllowance: 0n, usdBalance: 0n });
    expect(await revalidateMarketStep(sellIntent, sellIntent.steps[0], d)).toEqual({ ok: true, skip: true, message: "Dispensado: a autorização já cobre as suas ofertas." });
    d.allowances = vi.fn().mockResolvedValue({ shareAllowance: 0n, usdAllowance: 0n, usdBalance: 0n });
    expect(await revalidateMarketStep(sellIntent, { ...sellIntent.steps[0], args: { amount: "5" } }, d)).toEqual({ ok: false, message: "Os valores mudaram; peça de novo." });
  });
  it("revalida cancelamento sem depender do NAV", async () => {
    const d = deps();
    d.order = vi.fn().mockResolvedValue({ id: 1n, fund: "0x0000000000000000000000000000000000000001", maker: sellIntent.from, side: 0, qty: 4n, price: 1000000n, expiresAt: 200n, status: 0, refusal: null, proofHash: null });
    const cancel: MarketIntent = { ...sellIntent, op: "cancel", steps: [{ id: "cancel", action: "cancel", label: "Cancelar", args: { id: "1" } }] };
    expect(await revalidateMarketStep(cancel, cancel.steps[0], d)).toEqual({ ok: true });
    expect(d.freshMarket).not.toHaveBeenCalled();
  });
});
describe("execução de passos", () => {
  it.each([true, false])("termina a sequência de callbacks com recusa %s", async refused => {
    let state: ProposalState = { phase: "sending", sent: true };
    const step = { id: "accept", action: "accept" as const, label: "Aceitar", args: { id: "2", maxBuyerPays: "42", minSellerReceives: "37" } };
    spies.send.mockImplementation(async (_f, _p, _a, _v, observe) => { observe("0x12", "pending"); observe("0x12", "success"); return { refused: refused ? [{ code: 7, data: 0n }] : [] }; });
    await executeMarketStep(sellIntent, step, "A", { onHash: hash => { state = reduceProposal(state, { type: "HASH", hash }); }, onResult: status => { state = reduceProposal(state, { type: "RESULT", status }); }, onRefused: message => { state = reduceProposal(state, { type: "REFUSED", message }); } });
    expect(state.phase).toBe(refused ? "failed" : "success");
    expect(state.hash).toBe("0x12");
    if (refused) { expect(state.message).toBe(explain(7, 0n).mensagem); expect(nextActionableStep([step], [state])).toBeNull(); }
  });
  it("trata simulação falsa como falha com a primeira recusa", async () => {
    const d = deps();
    d.order = vi.fn().mockResolvedValue({ id: 1n, fund: "0x0000000000000000000000000000000000000001", maker: "0x0000000000000000000000000000000000000002", side: 0, qty: 4n, price: 1000000n, expiresAt: 200n, status: 0, refusal: null, proofHash: null });
    d.quote = vi.fn().mockResolvedValue({ gross: 4n, spread: 0n, penalty: 0n, buyerPays: 4n, sellerReceives: 4n, treasuryAmount: 0n });
    d.shareBalance = vi.fn().mockResolvedValue(4n); d.preview = vi.fn().mockResolvedValue([{ code: 4, data: 60n }]);
    d.requirements = vi.fn().mockResolvedValue({ seller: "0x0000000000000000000000000000000000000002", buyer: sellIntent.from, shareAllowance: 4n, buyerBalance: 4n, buyerAllowance: 4n });
    spies.simulate.mockResolvedValue({ result: false });
    const step = { id: "accept", action: "accept" as const, label: "Aceitar", args: { id: "1", maxBuyerPays: "4", minSellerReceives: "4" } };
    let state: ProposalState = { phase: "simulating", key: "k" };
    try { await simulateMarketStep({ ...sellIntent, op: "accept" }, step, Date.now, d); }
    catch (error) { state = reduceProposal(state, { type: "SIMULATE_FAIL", key: "k", message: (error as Error).message }); }
    expect(state.phase).toBe("failed");
    expect(state.message).toBe(explain(4, 60n).mensagem);
  });
  const handlers = () => ({ onHash: vi.fn(), onResult: vi.fn(), onRefused: vi.fn() });
  it("rejeita mudança de conta sem enviar", async () => {
    await expect(executeMarketStep(sellIntent, sellIntent.steps[1], "B", handlers())).rejects.toThrow("A conta ativa mudou.");
    expect(spies.send).not.toHaveBeenCalled();
  });
  it("calcula o vencimento no envio", async () => {
    spies.send.mockResolvedValue({ refused: [] });
    await executeMarketStep(sellIntent, sellIntent.steps[1], "A", handlers(), () => 2000000);
    expect(spies.send).toHaveBeenCalledWith(0, "A", "createSell", { qty: 4n, price: 1000000n, expiresAt: 88400n }, expect.any(Function));
  });
  it.each([true, false])("só publica sucesso após verificar recusa: %s", async (refused) => {
    const events: string[] = []; const h = { onHash: () => events.push("hash"), onResult: (s: string) => events.push(s), onRefused: (m: string) => events.push(m) };
    spies.send.mockImplementation(async (_f, _p, _a, _v, observe) => { observe("0x12", "pending"); observe("0x12", "success"); return { refused: refused ? [{ code: 7, data: 0n }] : [] }; });
    await executeMarketStep(sellIntent, { id: "accept", action: "accept", label: "Aceitar", args: { id: "2", maxBuyerPays: "42", minSellerReceives: "37" } }, "A", h);
    expect(events).toEqual(["hash", refused ? explain(7, 0n).mensagem : "success"]);
    expect(spies.send.mock.calls[0][3]).toEqual({ id: 2n, maxBuyerPays: 42n, minSellerReceives: 37n });
  });
  it("recusa por preço usa o NAV registrado na recusa", async () => {
    const h = handlers();
    spies.send.mockResolvedValue({ refused: [{ code: 8, data: 20000000n }] });
    await executeMarketStep(sellIntent, sellIntent.steps[1], "A", h);
    expect(h.onRefused).toHaveBeenCalledWith(explain(8, 20000000n).mensagem);
  });
  it("repassa reversão imediatamente", async () => {
    const h = handlers(); spies.send.mockImplementation(async (_f, _p, _a, _v, observe) => { observe("0x12", "reverted"); throw new Error("revertida"); });
    await expect(executeMarketStep(sellIntent, sellIntent.steps[1], "A", h)).rejects.toThrow();
    expect(h.onResult).toHaveBeenCalledWith("reverted");
  });
});
it("avança somente após sucesso e bloqueia falha ou obsolescência", () => {
  expect(nextActionableStep(intent.steps, [{ phase: "success" }, { phase: "ready" }])).toBe(1);
  expect(nextActionableStep(intent.steps, [{ phase: "failed" }, { phase: "idle" }])).toBeNull();
  expect(nextActionableStep(intent.steps, [{ phase: "success" }, { phase: "success" }])).toBeNull();
  expect(nextActionableStep(intent.steps, [{ phase: "stale" }, { phase: "idle" }])).toBeNull();
});
