import { servicoCambio } from "@/lib/cambio/server";
import { createOpenAI } from "@ai-sdk/openai";
import { convertToModelMessages, stepCountIs, streamText } from "ai";
import { loadAgentConfig } from "@/agent/config";
import { createBudget } from "@/agent/guards/budget";
import { createIpLimiter } from "@/agent/guards/rate-limit";
import { createAgentHandler } from "@/agent/handler";
import { logAgent, logProviderError } from "@/agent/log";
import { buildSystemPrompt } from "@/agent/prompts/system";
import { createAgentTools } from "@/agent/tools";
import { realReadDeps } from "@/agent/tools/read/deps";
import { isSameOrigin } from "@/lib/operator-auth";

export const runtime = "nodejs";
const config = loadAgentConfig();
// Limites em memória por instância única do Render; reiniciam com o processo.
const budget = createBudget({ dailyCalls: config.dailyCallBudget, maxConcurrent: config.maxConcurrent });
const limiter = createIpLimiter(config.perIpPerMinute);
export const POST = createAgentHandler({ config, budget, limiter, isSameOrigin, log: logAgent,
  async stream({ messages, context, signal, requestId, start }) {
    servicoCambio.retrato();
    const tools = createAgentTools(realReadDeps, context, { marketActions: config.marketActions, cambio: () => servicoCambio.retrato() });
    const model = createOpenAI({ apiKey: config.apiKey })(config.model);
    let funds: { fundIndex: number; symbol: string; name: string }[] | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const catalog = await Promise.race([
        realReadDeps.catalog(),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Tempo esgotado")), 3_000); }),
      ]);
      funds = catalog.map(({ index, symbol, name }) => ({ fundIndex: index, symbol, name }));
    } catch {
      // Sem catálogo, o prompt mantém a orientação de consultar listFunds.
    } finally {
      if (timeout) clearTimeout(timeout);
    }
    const result = streamText({ model, system: buildSystemPrompt(context, { marketActions: config.marketActions, funds }), messages: await convertToModelMessages(messages), tools, stopWhen: stepCountIs(config.maxSteps), maxOutputTokens: config.maxOutputTokens, abortSignal: signal, onError: ({ error }) => logProviderError(error, requestId, config.model, start) });
    return result.toUIMessageStreamResponse({ onError: () => "Não foi possível obter uma resposta do assistente." });
  },
});
