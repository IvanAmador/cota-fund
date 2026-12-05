import { describe, expect, it, vi } from "vitest";
import { loadAgentConfig } from "./config";
import { createBudget } from "./guards/budget";
import { createIpLimiter } from "./guards/rate-limit";
import { createAgentHandler } from "./handler";
import { createAgentTools } from "./tools";
import { testReadDeps } from "./tools/read/test-deps";

const config = { ...loadAgentConfig({ OPENAI_API_KEY: "secret-key", AGENT_MODEL: "test" }), timeoutMs: 1000 };
const request = (body = JSON.stringify({ context: { route: "/" }, messages: [{ role: "user", parts: [{ type: "text", text: "conteúdo privado" }] }] })) => new Request("http://localhost/api/agent", { method: "POST", body });
function setup(overrides: Partial<Parameters<typeof createAgentHandler>[0]> = {}) {
  const stream = vi.fn(async () => new Response("ok"));
  const log = vi.fn();
  const budget = createBudget({ dailyCalls: 10, maxConcurrent: 1 });
  const handler = createAgentHandler({ config, budget, limiter: createIpLimiter(100), stream, log, isSameOrigin: () => true, ...overrides });
  return { handler, stream, log, budget };
}
describe("handler", () => {
  it("rejeita agente desligado e origem inválida antes do stream", async () => {
    for (const cfg of [{ ...config, enabled: false }, { ...config, apiKey: undefined }]) {
      const x = setup({ config: cfg }); expect((await x.handler(request())).status).toBe(503); expect(x.stream).not.toHaveBeenCalled();
    }
    expect((await setup({ isSameOrigin: () => false }).handler(request())).status).toBe(403);
  });
  it("aplica limite de IP e valida corpo antes de reservar", async () => {
    const x = setup({ limiter: createIpLimiter(1) });
    expect((await x.handler(request("{"))).status).toBe(400);
    expect((await x.handler(request())).status).toBe(429);
    expect(x.budget.tryReserve().ok).toBe(true);
    expect((await setup({ config: { ...config, maxBodyBytes: 2 } }).handler(request())).status).toBe(413);
  });
  it("retorna TOO_LARGE quando o histórico excede o limite", async () => {
    const x = setup({ config: { ...config, maxInputChars: 1 } });
    const response = await x.handler(request());
    expect(response.status).toBe(413);
    expect((await response.json()).code).toBe("TOO_LARGE");
    expect(x.stream).not.toHaveBeenCalled();
  });
  it("retorna orçamento esgotado e libera após falha inicial", async () => {
    const b = createBudget({ dailyCalls: 1, maxConcurrent: 1 });
    const x = setup({ budget: b, stream: vi.fn(async () => { throw Error("privado"); }) });
    expect((await x.handler(request())).status).toBe(502);
    expect((await (await x.handler(request())).json()).code).toBe("BUDGET_DAILY");
    expect(JSON.stringify(x.log.mock.calls)).not.toContain("conteúdo privado");
    expect(JSON.stringify(x.log.mock.calls)).not.toContain("secret-key");
  });
  it.each(["close", "error", "cancel", "timeout"])("mantém reserva até %s", async mode => {
    const timeout = new AbortController();
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    try {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const x = setup({ stream: vi.fn(async () => new Response(new ReadableStream({ start(c) { controller = c; } }))) });
    const response = await x.handler(request());
    expect((await (await x.handler(request())).json()).code).toBe("BUSY");
    const reader = response.body!.getReader();
    if (mode === "close") controller.close();
    if (mode === "error") controller.error(new Error("falha"));
    if (mode === "timeout") timeout.abort(new DOMException("tempo esgotado", "TimeoutError"));
    if (mode === "cancel") await reader.cancel();
    else await reader.read().catch(() => undefined);
    expect(x.budget.tryReserve().ok).toBe(true);
    } finally { timeoutSpy.mockRestore(); }
  });
  it("não permite obter fonte não recuperada", async () => {
    const tools = createAgentTools(testReadDeps(), { route: "/" });
    expect(await tools.getSnippet.execute!({ id: "inexistente" }, { toolCallId: "1", messages: [], context: {} })).toEqual({ error: "fonte não recuperada" });
  });
  it("configura cabeçalhos de segurança", async () => {
    // O Next carrega este arquivo JavaScript sem declaração TypeScript.
    // @ts-expect-error next.config.mjs não possui declaração de tipos
    const { default: nextConfig } = await import("../next.config.mjs");
    const routes = await nextConfig.headers();
    expect(routes.some((route: { headers: { key: string; value: string }[] }) => route.headers.some(header => header.key === "Content-Security-Policy" && header.value === "object-src 'none'; base-uri 'self'; frame-ancestors 'none'") && route.headers.some(header => header.key === "X-Content-Type-Options" && header.value === "nosniff"))).toBe(true);
  });
});
