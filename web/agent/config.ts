// AI SDK 7: stepCountIs é um alias de isStepCount; convertToModelMessages é async.
export interface AgentConfig {
  enabled: boolean;
  marketActions: boolean;
  apiKey: string | undefined;
  model: string;
  maxBodyBytes: number;
  maxMessages: number;
  maxInputChars: number;
  maxSteps: number;
  maxOutputTokens: number;
  timeoutMs: number;
  perIpPerMinute: number;
  dailyCallBudget: number;
  maxConcurrent: number;
  trustedProxyHops: number;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadAgentConfig(env: Record<string, string | undefined> = process.env): AgentConfig {
  const apiKey = env.OPENAI_API_KEY?.trim() || undefined;
  const model = env.AGENT_MODEL?.trim() ?? "";
  const disabled = ["0", "false", "off"].includes(env.AGENT_ENABLED?.trim().toLowerCase() ?? "");
  return {
    enabled: Boolean(apiKey && model && !disabled),
    marketActions: ["1", "true", "on"].includes(env.AGENT_MARKET_ACTIONS?.trim().toLowerCase() ?? ""),
    apiKey,
    model,
    maxBodyBytes: positiveInteger(env.AGENT_MAX_BODY_BYTES, 16384),
    maxMessages: positiveInteger(env.AGENT_MAX_MESSAGES, 12),
    maxInputChars: positiveInteger(env.AGENT_MAX_INPUT_CHARS, 1500),
    maxSteps: positiveInteger(env.AGENT_MAX_STEPS, 4),
    maxOutputTokens: positiveInteger(env.AGENT_MAX_OUTPUT_TOKENS, 600),
    timeoutMs: positiveInteger(env.AGENT_TIMEOUT_MS, 30000),
    perIpPerMinute: positiveInteger(env.AGENT_PER_IP_PER_MINUTE, 8),
    dailyCallBudget: positiveInteger(env.AGENT_DAILY_CALL_BUDGET, 400),
    maxConcurrent: positiveInteger(env.AGENT_MAX_CONCURRENT, 3),
    trustedProxyHops: positiveInteger(env.TRUSTED_PROXY_HOPS, 1),
  };
}
