import type { UIMessage } from "ai";
import type { AgentConfig } from "./config";
import { createBudget } from "./guards/budget";
import { clientIp, createIpLimiter } from "./guards/rate-limit";
import { readBodyCapped, validateAgentRequest, type AgentContext } from "./guards/request-validation";

export interface HandlerDeps {
  config: AgentConfig;
  budget: ReturnType<typeof createBudget>;
  limiter: ReturnType<typeof createIpLimiter>;
  stream(args: { messages: UIMessage[]; context: AgentContext; signal: AbortSignal; requestId: string; start: number }): Promise<Response>;
  log(entry: Record<string, unknown>): void;
  isSameOrigin(headers: Headers): boolean;
  now?: () => number;
}

export function createAgentHandler(deps: HandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const { config } = deps;
    const now = deps.now ?? Date.now;
    const start = now();
    const requestId = crypto.randomUUID();
    const record = (status: number, errorCategory?: string) => deps.log({ requestId, model: config.model, durationMs: now() - start, status, ...(errorCategory ? { errorCategory } : {}) });
    const fail = (status: number, code: string, error: string) => { record(status, code); return Response.json({ code, error }, { status }); };
    if (!config.enabled || !config.apiKey) return fail(503, "AGENT_OFF", "Assistente indisponível.");
    if (!deps.isSameOrigin(req.headers)) return fail(403, "FORBIDDEN_ORIGIN", "Origem não permitida.");
    if (!deps.limiter.allow(clientIp(req.headers, config.trustedProxyHops))) return fail(429, "RATE_LIMITED", "Muitas requisições. Tente novamente mais tarde.");
    let body: Awaited<ReturnType<typeof readBodyCapped>>;
    try { body = await readBodyCapped(req, config.maxBodyBytes); } catch { return fail(400, "BAD_REQUEST", "Requisição inválida."); }
    if (!body.ok) return fail(413, "TOO_LARGE", "Requisição muito grande.");
    const parsed = validateAgentRequest(body.text, config);
    if (!parsed.ok) return fail(parsed.status, parsed.status === 413 ? "TOO_LARGE" : "BAD_REQUEST", parsed.error);
    const reservation = deps.budget.tryReserve();
    if (!reservation.ok) return reservation.reason === "daily" ? fail(429, "BUDGET_DAILY", "Limite diário atingido.") : fail(429, "BUSY", "Assistente ocupado. Tente novamente.");
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(config.timeoutMs)]);
    let released = false;
    const release = (status: number, category?: string) => { if (released) return; released = true; signal.removeEventListener("abort", onAbort); reservation.release(); record(status, category); };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    const onAbort = () => { release(502, "UPSTREAM"); if (output) { try { output.error(new Error("Assistente indisponível.")); } catch {} } if (reader) void reader.cancel().catch(() => undefined); };
    signal.addEventListener("abort", onAbort, { once: true });
    if (signal.aborted) onAbort();
    try {
      const response = await Promise.race([
        deps.stream({ ...parsed.value, signal, requestId, start }),
        new Promise<never>((_, reject) => { if (signal.aborted) reject(new Error("abort")); else signal.addEventListener("abort", () => reject(new Error("abort")), { once: true }); }),
      ]);
      if (!response.body) { release(response.status); return response; }
      reader = response.body.getReader();
      const wrapped = new ReadableStream<Uint8Array>({
        start(controller) { output = controller; if (signal.aborted) { try { controller.error(new Error("Assistente indisponível.")); } catch {} void reader?.cancel().catch(() => undefined); } },
        async pull(controller) {
          try { const result = await reader!.read(); if (result.done) { release(response.status); controller.close(); } else controller.enqueue(result.value); }
          catch { release(502, "UPSTREAM"); try { controller.error(new Error("Assistente indisponível.")); } catch {} }
        },
        async cancel(reason) { release(response.status); await reader!.cancel(reason).catch(() => undefined); },
      });
      return new Response(wrapped, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch {
      release(502, "UPSTREAM");
      return Response.json({ code: "UPSTREAM", error: "Não foi possível obter uma resposta do assistente." }, { status: 502 });
    }
  };
}
