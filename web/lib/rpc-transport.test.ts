import { afterEach, describe, expect, it, vi } from "vitest";
import { resilientTransport } from "./rpc-transport";

let id = 0;
function client() {
  return resilientTransport([`https://rpc${id++}.example`], 8000)({}).request;
}
function ok(result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200, headers: { "content-type": "application/json" } });
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("resilient transport", () => {
  it("preserves the first RPC range error without calling the second RPC", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "exceed maximum block range: 50000" } }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValue(new Response("eth_getLogs is limited to a 200 range", { status: 413 }));
    vi.stubGlobal("fetch", fetch);
    const request = resilientTransport([`https://rpc${id++}.example`, `https://rpc${id++}.example`], 8000)({}).request;
    await expect(request({ method: "eth_getLogs", params: [{}] })).rejects.toThrow("exceed maximum block range: 50000");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("falls back after the first RPC exhausts its 429 retries", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response("limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("limited", { status: 429 }))
      .mockResolvedValue(ok("0x1"));
    vi.stubGlobal("fetch", fetch);
    const request = resilientTransport([`https://rpc${id++}.example`, `https://rpc${id++}.example`], 8000)({}).request;
    expect(await request({ method: "eth_blockNumber" })).toBe("0x1");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("never sends eth_getLogs to the backup RPC (its 200-block limit would poison the range learning)", async () => {
    const urls: string[] = [];
    const fetch = vi.fn((input: RequestInfo | URL) => { urls.push(String(input)); return Promise.resolve(new Response("limited", { status: 429 })); });
    vi.stubGlobal("fetch", fetch);
    const primary = `https://rpc${id++}.example`, backup = `https://rpc${id++}.example`;
    const request = resilientTransport([primary, backup], 8000)({}).request;
    await expect(request({ method: "eth_getLogs", params: [{}] })).rejects.toThrow();
    expect(urls.length).toBeGreaterThan(1);
    expect(urls.every((url) => url.startsWith(primary))).toBe(true);
  });

  it("still falls back to the backup RPC for other reads", async () => {
    const fetch = vi.fn((input: RequestInfo | URL) => Promise.resolve(String(input).includes("rpcb") ? ok("0x2") : new Response("limited", { status: 429 })));
    vi.stubGlobal("fetch", fetch);
    const request = resilientTransport([`https://rpca${id++}.example`, `https://rpcb${id++}.example`], 8000)({}).request;
    expect(await request({ method: "eth_chainId" })).toBe("0x2");
  });

  it("does not fall back on execution revert", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "execution reverted" } }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    const request = resilientTransport([`https://rpc${id++}.example`, `https://rpc${id++}.example`], 8000)({}).request;
    await expect(request({ method: "eth_call", params: [{}, "latest"] })).rejects.toThrow("execution reverted");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("deduplicates identical in-flight reads and caches the result", async () => {
    let finish!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetch);
    const request = client();
    const a = request({ method: "eth_blockNumber" });
    const b = request({ method: "eth_blockNumber" });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    finish(ok("0x1"));
    expect(await Promise.all([a, b])).toEqual(["0x1", "0x1"]);
    expect(await request({ method: "eth_blockNumber" })).toBe("0x1");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("limits concurrent requests to four", async () => {
    let active = 0, maximum = 0;
    const finish: Array<() => void> = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => {
      active++; maximum = Math.max(active, maximum);
      finish.push(() => { active--; resolve(ok("0x1")); });
    })));
    const request = client();
    const calls = Array.from({ length: 8 }, (_, i) => request({ method: "eth_getBalance", params: [`0x${i.toString().padStart(40, "0")}` as `0x${string}`, "latest"] }));
    await vi.waitFor(() => expect(finish).toHaveLength(4));
    finish.splice(0).forEach((done) => done());
    await vi.waitFor(() => expect(finish).toHaveLength(4));
    finish.splice(0).forEach((done) => done());
    await Promise.all(calls);
    expect(maximum).toBe(4);
  });

  it("retries HTTP 429", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("limited", { status: 429 })).mockResolvedValue(ok("0x1"));
    vi.stubGlobal("fetch", fetch);
    expect(await client()({ method: "eth_blockNumber" })).toBe("0x1");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["execution reverted", "block range too large"])("does not retry %s", async (message) => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32000, message } }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetch);
    await expect(client()({ method: "eth_getLogs", params: [{}] })).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("does not cache transaction submissions", async () => {
    const fetch = vi.fn().mockImplementation(async () => ok("0x1234"));
    vi.stubGlobal("fetch", fetch);
    const request = client();
    await request({ method: "eth_sendRawTransaction", params: ["0x1234"] });
    await request({ method: "eth_sendRawTransaction", params: ["0x1234"] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("descarta o cache de leitura depois de confirmar uma transação", async () => {
    const answers = ["0x1", "0x2"];
    const fetch = vi.fn().mockImplementation(async (_url: string, init: { body: string }) => {
      const method = JSON.parse(init.body).method;
      return ok(method === "eth_getTransactionReceipt" ? "0xrecibo" : answers.shift() ?? "0x2");
    });
    vi.stubGlobal("fetch", fetch);
    const request = client();
    expect(await request({ method: "eth_call", params: [{ to: "0xabc" }, "latest"] })).toBe("0x1");
    await request({ method: "eth_getTransactionReceipt", params: ["0xhash"] });
    expect(await request({ method: "eth_call", params: [{ to: "0xabc" }, "latest"] })).toBe("0x2");
  });
});
