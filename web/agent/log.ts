export function logAgent(entry: Record<string, unknown>): void {
  const { requestId, model, durationMs, steps, usage, errorCategory, status } = entry;
  console.log(JSON.stringify({ requestId, model, durationMs, steps, usage, errorCategory, status }));
}

export function categorizeProviderError(error: unknown): string {
  if (!error || typeof error !== "object") return "unknown";
  const candidate = error as { name?: unknown; statusCode?: unknown };
  if (candidate.name === "TimeoutError") return "timeout";
  if (candidate.name === "AbortError") return "abort";
  if (candidate.statusCode === 401) return "provider_401";
  if (candidate.statusCode === 429) return "provider_429";
  if (typeof candidate.statusCode === "number" && candidate.statusCode >= 500 && candidate.statusCode < 600) return "provider_5xx";
  return "unknown";
}

export function logProviderError(error: unknown, requestId: string, model: string, start: number): void {
  logAgent({ requestId, model, durationMs: Date.now() - start, status: 502, errorCategory: categorizeProviderError(error) });
}
