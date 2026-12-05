import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collectLogs, rangeHint, resetLogsLearning } from "./logs";
import { resilientTransport } from "./rpc-transport";

describe("collectLogs", () => {
  beforeEach(() => resetLogsLearning());
  afterEach(() => vi.unstubAllGlobals());
  it("lê o limite informado pelo RPC", () => {
    expect(rangeHint("Under the Free tier plan, you can make eth_getLogs requests with up to a 10 block range.")).toBe(10);
    expect(rangeHint("eth_getLogs is limited to a 200 range")).toBe(200);
    expect(rangeHint("exceed maximum block range: 50000")).toBe(50000);
    expect(rangeHint("max block range 50000")).toBe(50000);
    expect(rangeHint("block range of 50000")).toBe(50000);
    expect(rangeHint("range is 50000 blocks")).toBe(50000);
    expect(rangeHint("erro qualquer")).toBeNull();
  });
  it("usa uma chamada só quando o RPC aceita", async () => {
    let calls = 0;
    const logs = await collectLogs(async () => { calls++; return [1, 2]; }, 5n, 100n);
    expect(logs).toEqual([1, 2]);
    expect(calls).toBe(1);
  });
  it("pagina quando o RPC recusa o intervalo e junta tudo em ordem", async () => {
    const ranges: Array<[bigint, bigint | "latest"]> = [];
    const logs = await collectLogs(async (from, to) => {
      ranges.push([from, to]);
      if (to === "latest" || Number(to) - Number(from) + 1 > 10) throw new Error("you can make eth_getLogs requests with up to a 10 block range");
      return [Number(from)];
    }, 100n, 125n);
    expect(logs).toEqual([100, 110, 120]);
    expect(ranges.slice(1).every(([from, to]) => to !== "latest" && Number(to) - Number(from) < 10)).toBe(true);
  });
  it("não mascara erros que não são de intervalo", async () => {
    await expect(collectLogs(async () => { throw new Error("rede fora do ar"); }, 0n, 10n)).rejects.toThrow("rede fora do ar");
  });
  it("divide intervalos sem dica, preserva a ordem e aprende para a próxima varredura", async () => {
    let calls = 0;
    let active = 0;
    let maxActive = 0;
    const fetcher = async (from: bigint, to: bigint | "latest") => {
      calls++;
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      if (to === "latest" || to - from + 1n > 5000n) throw new Error("block range rejected");
      return Array.from({ length: Number(to - from + 1n) }, (_, i) => Number(from) + i);
    };
    const expected = Array.from({ length: 64001 }, (_, i) => i);
    expect(await collectLogs(fetcher, 0n, 64000n)).toEqual(expected);
    const firstCalls = calls;
    expect(firstCalls).toBeLessThan(50);
    expect(maxActive).toBeLessThanOrEqual(4);
    calls = 0;
    expect(await collectLogs(fetcher, 0n, 64000n)).toEqual(expected);
    expect(calls).toBeLessThan(firstCalls);
  });
  it("mantém o passo informado de 200 blocos", async () => {
    const ranges: Array<[bigint, bigint | "latest"]> = [];
    const logs = await collectLogs(async (from, to) => {
      ranges.push([from, to]);
      if (to === "latest" || to - from + 1n > 200n) throw new Error("limited to a 200 range");
      return [Number(from)];
    }, 0n, 450n);
    expect(logs).toEqual([0, 200, 400]);
    expect(ranges.slice(1)).toEqual([[0n, 199n], [200n, 399n], [400n, 450n]]);
  });
  it("aprende a dica para evitar nova tentativa do intervalo completo", async () => {
    const ranges: Array<[bigint, bigint | "latest"]> = [];
    const fetcher = async (from: bigint, to: bigint | "latest") => {
      ranges.push([from, to]);
      if (to === "latest" || to - from + 1n > 200n) throw new Error("limited to a 200 range");
      return [from];
    };
    await collectLogs(fetcher, 0n, 450n);
    ranges.length = 0;
    await collectLogs(fetcher, 0n, 450n);
    expect(ranges).toEqual([[0n, 199n], [200n, 399n], [400n, 450n]]);
  });
  it("reduz o limite aprendido quando uma página recebe dica menor", async () => {
    let limit = 200n;
    const ranges: Array<[bigint, bigint | "latest"]> = [];
    const fetcher = async (from: bigint, to: bigint | "latest") => {
      ranges.push([from, to]);
      if (to === "latest" || to - from + 1n > limit) throw new Error(`limited to a ${limit} range`);
      return [from];
    };
    await collectLogs(fetcher, 0n, 450n);
    limit = 100n;
    await collectLogs(fetcher, 0n, 450n);
    ranges.length = 0;
    await collectLogs(fetcher, 0n, 250n);
    expect(ranges).toEqual([[0n, 99n], [100n, 199n], [200n, 250n]]);
  });
  it("usa a dica do PublicNode para consultar 472 mil blocos", async () => {
    const ranges: Array<[bigint, bigint]> = [];
    const logs = await collectLogs(async (from, to) => {
      if (to === "latest") throw new Error("inesperado");
      ranges.push([from, to]);
      if (to - from + 1n > 50000n) throw new Error("exceed maximum block range: 50000");
      return [Number(from)];
    }, 0n, 471999n);
    expect(ranges).toHaveLength(11);
    expect(logs).toEqual([0, 50000, 100000, 150000, 200000, 250000, 300000, 350000, 400000, 450000]);
  });
  it("preserva a dica de 200 blocos no corpo JSON de HTTP 413", async () => {
    const ranges: Array<[bigint, bigint]> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
      const { params: [filter] } = JSON.parse(init.body);
      const from = BigInt(filter.fromBlock), to = BigInt(filter.toBlock);
      ranges.push([from, to]);
      const body = to - from + 1n > 200n
        ? { jsonrpc: "2.0", id: 1, error: { code: -32000, message: "eth_getLogs is limited to a 200 range" } }
        : { jsonrpc: "2.0", id: 1, result: [Number(from)] };
      return new Response(JSON.stringify(body), { status: to - from + 1n > 200n ? 413 : 200, headers: { "content-type": "application/json" } });
    }));
    const request = resilientTransport(["https://logs-413.example"], 8000)({}).request;
    const logs = await collectLogs(async (from, to) => {
      if (to === "latest") throw new Error("inesperado");
      return await request({ method: "eth_getLogs", params: [{ fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }] }) as unknown as number[];
    }, 0n, 450n);
    expect(logs).toEqual([0, 200, 400]);
    expect(ranges).toEqual([[0n, 450n], [0n, 199n], [200n, 399n], [400n, 450n]]);
  });
  it("limita a consulta a 150 chamadas com erro genérico", async () => {
    let calls = 0;
    await expect(collectLogs(async () => {
      calls++;
      throw new Error("block range rejected: detalhe privado");
    }, 0n, 100000n)).rejects.toThrow("Consulta de eventos grande demais.");
    expect(calls).toBeLessThanOrEqual(150);
  });
  it("relança a recusa de um único bloco", async () => {
    const error = new Error("block range rejected");
    await expect(collectLogs(async () => { throw error; }, 7n, 7n)).rejects.toBe(error);
  });
});
