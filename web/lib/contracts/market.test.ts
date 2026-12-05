import { describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ getLogs: vi.fn(), getBlockNumber: vi.fn(), readContract: vi.fn(), waitForTransactionReceipt: vi.fn(), writeContract: vi.fn(), renew: vi.fn() }));
vi.mock("viem", async (importOriginal) => ({ ...await importOriginal<typeof import("viem")>(), createWalletClient: () => ({ writeContract: fake.writeContract }) }));
vi.mock("@/lib/auto-renew", () => ({ renewSimulatedFeedsIfStale: fake.renew }));
vi.mock("@/lib/chain", () => ({ chain: { id: 31337 }, walletTransport: vi.fn() }));
vi.mock("@/lib/contracts/clients", () => ({ MARKET: "0x0000000000000000000000000000000000000001", USD: "0x0000000000000000000000000000000000000002", fundAddress: vi.fn(), publicClient: () => fake }));
vi.mock("@/lib/logs", () => ({ deploymentBlock: () => 0n, collectLogs: (fetcher: (from: bigint, to: bigint | "latest") => unknown, from = 0n) => fetcher(from, "latest") }));

describe("cachedLogs", () => {
  it("revarre a janela, substitui eventos e devolve eventos novos ordenados sem duplicatas", async () => {
    const { cachedLogs } = await import("./market");
    const old = { blockNumber: 5n, transactionHash: "0xa", logIndex: 0 };
    const replaced = { blockNumber: 90n, transactionHash: "0xb", logIndex: 0 };
    const added = { blockNumber: 105n, transactionHash: "0xc", logIndex: 1 };
    fake.getBlockNumber.mockResolvedValueOnce(100n).mockResolvedValueOnce(110n);
    const fetcher = vi.fn().mockResolvedValueOnce([replaced, old]).mockResolvedValueOnce([added, replaced, replaced]);
    expect(await cachedLogs("incremental", fetcher)).toEqual([old, replaced]);
    expect(await cachedLogs("incremental", fetcher)).toEqual([old, replaced, added]);
    expect(fetcher.mock.calls).toEqual([[0n, "latest"], [80n, "latest"]]);
  });
  it("preserva o estado anterior em caso de erro", async () => {
    const { cachedLogs } = await import("./market");
    const log = { blockNumber: 10n, transactionHash: "0xa", logIndex: 0 };
    fake.getBlockNumber.mockResolvedValueOnce(100n).mockResolvedValueOnce(110n).mockResolvedValueOnce(120n);
    const fetcher = vi.fn().mockResolvedValueOnce([log]).mockRejectedValueOnce(new Error("falha")).mockResolvedValueOnce([]);
    await cachedLogs("error", fetcher);
    await expect(cachedLogs("error", fetcher)).rejects.toThrow("falha");
    expect(await cachedLogs("error", fetcher)).toEqual([log]);
    expect(fetcher.mock.calls[2]).toEqual([80n, "latest"]);
  });
  it("compartilha a varredura concorrente da mesma chave", async () => {
    const { cachedLogs } = await import("./market");
    fake.getBlockNumber.mockClear();
    fake.getBlockNumber.mockResolvedValueOnce(100n);
    let resolve!: (value: Array<{ blockNumber: bigint; transactionHash: string; logIndex: number }>) => void;
    const fetcher = vi.fn(() => new Promise<Array<{ blockNumber: bigint; transactionHash: string; logIndex: number }>>((done) => { resolve = done; }));
    const first = cachedLogs("concurrent", fetcher);
    const second = cachedLogs("concurrent", fetcher);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    resolve([]);
    expect(await Promise.all([first, second])).toEqual([[], []]);
    expect(fake.getBlockNumber).toHaveBeenCalledTimes(1);
  });
});

describe("readOrdersOf", () => {
  it("lê todas as 60 ofertas do usuário sem filtrar por fundo", async () => {
    const maker = "0x0000000000000000000000000000000000000003" as const;
    fake.getLogs.mockResolvedValue(Array.from({ length: 60 }, (_, i) => ({ args: { id: BigInt(i + 1) } })));
    fake.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => functionName === "status" ? 0 : { fund: maker, maker, side: 0, qty: 1n, price: 2n, expiresAt: 100n });
    const { readOrdersOf } = await import("./market");
    expect(await readOrdersOf(maker)).toHaveLength(60);
    expect(fake.getLogs.mock.calls[0][0].args).toEqual({ maker });
    expect(fake.readContract).toHaveBeenCalledTimes(120);
  });
  it("rejeita mais de 1000 eventos", async () => {
    fake.getLogs.mockResolvedValue(Array.from({ length: 1001 }, (_, i) => ({ args: { id: BigInt(i + 1) } })));
    const { readOrdersOf } = await import("./market");
    await expect(readOrdersOf("0x0000000000000000000000000000000000000003")).rejects.toThrow();
  });
});

it("cancela no Anvil sem renovar os feeds", async () => {
  fake.renew.mockClear();
  fake.writeContract.mockResolvedValue("0x1234");
  fake.waitForTransactionReceipt.mockResolvedValue({ status: "success", logs: [] });
  const { sendMarketAction } = await import("./market");
  await sendMarketAction(0, "A", "cancel", { id: 1n });
  expect(fake.writeContract).toHaveBeenCalledWith(expect.objectContaining({ functionName: "cancel", args: [1n] }));
  expect(fake.renew).not.toHaveBeenCalled();
});
