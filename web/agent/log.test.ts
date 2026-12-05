import { describe, expect, it, vi } from "vitest";
import { streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { categorizeProviderError, logProviderError } from "./log";

describe("erros do provedor", () => {
  it("classifica apenas o status ou o nome do erro", () => {
    expect(categorizeProviderError({ statusCode: 401 })).toBe("provider_401");
    expect(categorizeProviderError({ statusCode: 429 })).toBe("provider_429");
    expect(categorizeProviderError({ statusCode: 500 })).toBe("provider_5xx");
    expect(categorizeProviderError(new DOMException("x", "AbortError"))).toBe("abort");
    expect(categorizeProviderError(new DOMException("x", "TimeoutError"))).toBe("timeout");
    const result = categorizeProviderError(new Error("sk-test-SEGREDO PROMPT-SECRETO"));
    expect(result).toBe("unknown");
    expect(JSON.stringify(result)).not.toContain("sk-test-SEGREDO");
    expect(JSON.stringify(result)).not.toContain("PROMPT-SECRETO");
  });

  it("registra falha do stream sem mensagem, prompt ou chave nos consoles", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const error = Object.assign(new Error("sk-test-SEGREDO PROMPT-SECRETO"), { statusCode: 401 });
      const model = new MockLanguageModelV4({ doStream: { stream: new ReadableStream({ start(controller) { controller.enqueue({ type: "error", error }); controller.close(); } }) } });
      const result = streamText({ model, prompt: "PROMPT-SECRETO", onError: ({ error: cause }) => logProviderError(cause, "id", "modelo", Date.now()) });
      await result.consumeStream();
      expect(log).toHaveBeenCalled();
      const output = JSON.stringify([log.mock.calls, errorLog.mock.calls]);
      expect(output).toContain("provider_401");
      expect(output).not.toContain("sk-test-SEGREDO");
      expect(output).not.toContain("PROMPT-SECRETO");
    } finally { log.mockRestore(); errorLog.mockRestore(); }
  });
});
