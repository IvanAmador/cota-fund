import { describe, expect, it, vi } from "vitest";
import { criarServicoCambio } from "./server";
const now = Date.UTC(2026, 11, 3, 15);
const item = (time = now) => ({ bid: "5.6173", timestamp: String(time / 1000) });
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
describe("serviço de câmbio", () => {
  it("compartilha busca, mantém cache e não expõe chave na URL", async () => {
    let time = now;
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => response({ USDBRL: item() }));
    const s = criarServicoCambio({ fetch: fetcher as typeof fetch, now: () => time, apiKey: () => "segredo" });
    const results = await Promise.all(Array.from({ length: 10 }, () => s.atual()));
    expect(results[0]).toMatchObject({ estado: "atual", taxaE6: "5617300" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0]?.[0])).not.toContain("segredo");
    expect((fetcher.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ "x-api-key": "segredo" });
    time += 299_000; await s.atual(); expect(fetcher).toHaveBeenCalledTimes(1);
    time += 1_000; await s.atual(); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("rejeita respostas inválidas e espera 60 segundos após falha", async () => {
    for (const body of [{ USDBRL: { ...item(), bid: "0" } }, { USDBRL: item(now + 600_000) }, { USDBRL: item(now - 8 * 86400_000) }]) {
      const s = criarServicoCambio({ fetch: vi.fn(async () => response(body)) as typeof fetch, now: () => now });
      expect(await s.atual()).toEqual({ estado: "indisponivel" });
    }
    let time = now; const f = vi.fn(async () => response({}, 429));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => time });
    await s.atual(); time += 59_000; await s.atual(); expect(f).toHaveBeenCalledTimes(1);
  });
  it("usa valor anterior até 24 horas", async () => {
    let time = now; const f = vi.fn().mockResolvedValueOnce(response({ USDBRL: item() })).mockResolvedValue(response({}, 429));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => time });
    await s.atual(); time += 300_000;
    expect(await s.atual()).toMatchObject({ estado: "desatualizado", obtidoEm: now });
    time = now + 86400_001; expect(await s.atual()).toEqual({ estado: "indisponivel" });
  });
  it("histórico busca dia anterior e compartilha e guarda resultado", async () => {
    const f = vi.fn(async () => response([item(Date.UTC(2026, 10, 27, 15))]));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => now });
    const [a, b] = await Promise.all([s.historico(["2026-11-28"]), s.historico(["2026-11-28"])]);
    expect(a).toEqual({ "2026-11-28": { taxaE6: "5617300", dataEfetiva: "2026-11-27" } }); expect(b).toEqual(a);
    await s.historico(["2026-11-28"]); expect(f).toHaveBeenCalledTimes(1);
  });
  it("retrato é imediato e timeout encerra busca", async () => {
    vi.useFakeTimers();
    try {
      const s = criarServicoCambio({ fetch: (() => new Promise(() => {})) as typeof fetch, now: () => now });
      expect(s.retrato()).toEqual({ estado: "indisponivel" });
      const p = s.atual(); await vi.advanceTimersByTimeAsync(4000);
      expect(await p).toEqual({ estado: "indisponivel" });
    } finally { vi.useRealTimers(); }
  });
  it("não envia chave ausente e rejeita HTML", async () => {
    const f = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response("<html>erro</html>"));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => now, apiKey: () => undefined });
    expect(await s.atual()).toEqual({ estado: "indisponivel" });
    expect(new Headers(f.mock.calls[0][1]?.headers).has("x-api-key")).toBe(false);
  });
  it("guarda histórico vazio de dia fechado", async () => {
    const f = vi.fn(async () => response([]));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => now });
    expect(await s.historico(["2026-12-02"])).toEqual({ "2026-12-02": null });
    await s.historico(["2026-12-02"]); expect(f).toHaveBeenCalledTimes(1);
  });
  it("expira o dia corrente inclusive após a virada em São Paulo", async () => {
    let time = Date.UTC(2026, 11, 4, 2, 58);
    const f = vi.fn(async () => response([]));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => time });
    await s.historico(["2026-12-03"]); time += 299_000;
    await s.historico(["2026-12-03"]); expect(f).toHaveBeenCalledTimes(1);
    time += 1_000; await s.historico(["2026-12-03"]); expect(f).toHaveBeenCalledTimes(2);
    time += 300_000; await s.historico(["2026-12-03"]); expect(f).toHaveBeenCalledTimes(2);
  });
  it("retenta falha histórica após 60 segundos", async () => {
    let time = now; const f = vi.fn().mockResolvedValueOnce(response({}, 429)).mockImplementation(async () => response([]));
    const s = criarServicoCambio({ fetch: f as typeof fetch, now: () => time });
    await s.historico(["2026-12-02"]); time += 59_000; await s.historico(["2026-12-02"]); expect(f).toHaveBeenCalledTimes(1);
    time += 1_000; await s.historico(["2026-12-02"]); expect(f).toHaveBeenCalledTimes(2);
  });
  it("limita buscas históricas simultâneas entre serviços", async () => {
    let ativos = 0, maximo = 0; const liberar: (() => void)[] = [];
    const f = vi.fn(async () => { ativos++; maximo = Math.max(maximo, ativos); await new Promise<void>(resolve => liberar.push(resolve)); ativos--; return response([]); });
    const a = criarServicoCambio({ fetch: f as typeof fetch, now: () => now });
    const b = criarServicoCambio({ fetch: f as typeof fetch, now: () => now });
    const p = Promise.all([a.historico(["2026-11-20", "2026-11-21", "2026-11-22"]), b.historico(["2026-11-23", "2026-11-24", "2026-11-25"])]);
    while (f.mock.calls.length < 6 || ativos > 0) { while (liberar.length) liberar.shift()!(); await new Promise(resolve => setTimeout(resolve, 0)); }
    await p; expect(maximo).toBe(3);
  });

});
