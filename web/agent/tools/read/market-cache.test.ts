import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zeroAddress } from "viem";

const fake = vi.hoisted(() => ({
  readMarket: vi.fn(), readOrdersOf: vi.fn(), readContract: vi.fn(), getBlock: vi.fn(), quote: vi.fn(), requirements: vi.fn(), preview: vi.fn(), wallet: vi.fn(),
}));
vi.mock("@/lib/contracts/market", () => ({ readMarket: fake.readMarket, readOrdersOf: fake.readOrdersOf, quoteOrder: fake.quote, acceptanceRequirements: fake.requirements }));
vi.mock("@/lib/contracts/token", () => ({ previewTransfer: fake.preview, walletData: fake.wallet }));
vi.mock("@/lib/fund-catalog-core", () => ({ loadFundCatalog: vi.fn() }));
vi.mock("@/lib/contracts/clients", () => ({ MARKET: "0x0000000000000000000000000000000000000001", USD: "0x0000000000000000000000000000000000000004", fundAddress: () => "0x0000000000000000000000000000000000000002", publicClient: () => ({ readContract: fake.readContract, getBlock: fake.getBlock }) }));

const snapshot = { orders: [], nav: { usd6: 100n, timestamp: 1, fresh: true, source: 1 }, bandBps: 100n, spreadBps: 1, penaltyBps: 2, usdBalance: 11n, usdAllowance: 12n, shareBalance: 13n, shareAllowance: 14n };
const who = "0x0000000000000000000000000000000000000003" as const;
describe("cache das dependências reais de mercado", () => {
  beforeEach(() => {
    vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(1_900_000_000_000); vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    fake.readMarket.mockImplementation(async () => { await fetch("https://rpc.invalid"); return snapshot; });
    fake.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => functionName === "penaltyAgeSecs" ? 600n : functionName === "fundInfo" ? { paused: false } : 23n);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("atualiza o NAV no cache ao ler o mercado sem cache", async () => {
    const { realReadDeps } = await import("./deps");
    expect((await realReadDeps.market(0)).nav.usd6).toBe(100n);
    fake.readMarket.mockResolvedValue({ ...snapshot, nav: { ...snapshot.nav, usd6: 200n } });
    expect((await realReadDeps.freshMarket(0)).nav.usd6).toBe(200n);
    expect((await realReadDeps.market(0)).nav.usd6).toBe(200n);
  });
  it("usa o timestamp do último bloco e não armazena leituras privadas", async () => {
    fake.getBlock.mockResolvedValue({ timestamp: 100n });
    const open = { id: 1n, fund: who, maker: who, side: 0, qty: 1n, price: 1n, expiresAt: 100n, status: 0, refusal: null, proofHash: null };
    fake.readOrdersOf.mockResolvedValue([open, { ...open, expiresAt: 99n }]);
    const { realReadDeps } = await import("./deps");
    expect(await realReadDeps.blockTime()).toBe(100);
    expect(await realReadDeps.openOrdersOf(who)).toEqual([open]);
    await realReadDeps.openOrdersOf(who);
    expect(fake.readOrdersOf).toHaveBeenCalledTimes(2);
    expect(await realReadDeps.allowances(0, who)).toEqual({ shareAllowance: 23n, usdAllowance: 23n, usdBalance: 23n });
    await realReadDeps.allowances(0, who);
    expect(fake.readContract).toHaveBeenCalledTimes(6);
  });

  it("reutiliza por menos de 15 segundos e renova no limite", async () => {
    const { realReadDeps } = await import("./deps");
    const first = await realReadDeps.market(0);
    vi.advanceTimersByTime(14999);
    const second = await realReadDeps.market(0);
    expect(fake.readMarket).toHaveBeenCalledTimes(1);
    expect(fake.readMarket).toHaveBeenCalledWith(0, zeroAddress);
    expect(second.asOf).toBe(first.asOf);
    vi.advanceTimersByTime(1);
    expect((await realReadDeps.market(0)).asOf).toBe(first.asOf + 15000);
    expect(fake.readMarket).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("não mantém falha da leitura pública no cache", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("falha"));
    const { realReadDeps } = await import("./deps");
    await expect(realReadDeps.market(0)).rejects.toThrow();
    await expect(realReadDeps.market(0)).resolves.toMatchObject({ scanned: 0 });
    expect(fake.readMarket).toHaveBeenCalledTimes(2);
  });
  it("compartilha uma leitura pública em voo", async () => {
    let release!: () => void;
    vi.mocked(fetch).mockReturnValueOnce(new Promise((resolve) => { release = () => resolve({ ok: true } as Response); }));
    const { realReadDeps } = await import("./deps");
    const first = realReadDeps.market(0); const second = realReadDeps.market(0);
    expect(fake.readMarket).toHaveBeenCalledTimes(1);
    release(); await Promise.all([first, second]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("limita a oito fundos e remove o menos recentemente usado", async () => {
    const { realReadDeps } = await import("./deps");
    for (let i = 0; i < 8; i++) await realReadDeps.market(i);
    await realReadDeps.market(0);
    await realReadDeps.market(8);
    await realReadDeps.market(0);
    expect(fake.readMarket).toHaveBeenCalledTimes(9);
    await realReadDeps.market(1);
    expect(fake.readMarket).toHaveBeenCalledTimes(10);
  });
  it("relê pausa e dados de carteira sem armazená-los no cache", async () => {
    const { realReadDeps } = await import("./deps");
    fake.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => functionName === "penaltyAgeSecs" ? 600n : functionName === "fundInfo" ? { paused: fake.readContract.mock.calls.filter(([arg]) => arg.functionName === "fundInfo").length > 1 } : 23n);
    expect((await realReadDeps.market(0)).paused).toBe(false);
    expect((await realReadDeps.market(0)).paused).toBe(true);
    await realReadDeps.shareBalance(0, who); await realReadDeps.shareBalance(0, who);
    await realReadDeps.quote(1n, who); await realReadDeps.quote(1n, who);
    const order = { id: 1n, fund: who, maker: who, side: 0, qty: 1n, price: 100n, expiresAt: 2000000000n, status: 0, refusal: null, proofHash: null };
    await realReadDeps.requirements(order, who); await realReadDeps.requirements(order, who);
    await realReadDeps.preview(0, who, who, 1n); await realReadDeps.preview(0, who, who, 1n);
    await realReadDeps.wallet(0, who); await realReadDeps.wallet(0, who);
    const balanceCalls = fake.readContract.mock.calls.filter(([arg]) => arg.functionName === "balanceOf");
    expect(balanceCalls).toHaveLength(2);
    expect(fake.quote).toHaveBeenCalledTimes(2); expect(fake.requirements).toHaveBeenCalledTimes(2); expect(fake.preview).toHaveBeenCalledTimes(2); expect(fake.wallet).toHaveBeenCalledTimes(2);
    expect(fake.readMarket).toHaveBeenCalledTimes(1);
    expect(await realReadDeps.market(0)).not.toHaveProperty("usdBalance");
  });
});
