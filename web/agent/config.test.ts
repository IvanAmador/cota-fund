import { describe, expect, it } from "vitest";
import { loadAgentConfig } from "@/agent/config";

const valid = { OPENAI_API_KEY: "test-key", AGENT_MODEL: "test-model", AGENT_ENABLED: "1" };

describe("loadAgentConfig", () => {
  it("ativa ações de mercado apenas com valores reconhecidos", () => {
    for (const value of ["1", " true ", "ON"]) expect(loadAgentConfig({ AGENT_MARKET_ACTIONS: value }).marketActions).toBe(true);
    for (const value of [undefined, "0", "false", "off", "yes", ""]) expect(loadAgentConfig({ AGENT_MARKET_ACTIONS: value }).marketActions).toBe(false);
  });
  it("exige chave, modelo e permite desligar o agente", () => {
    expect(loadAgentConfig({ AGENT_MODEL: "model" }).enabled).toBe(false);
    expect(loadAgentConfig({ ...valid, AGENT_ENABLED: "0" }).enabled).toBe(false);
    expect(loadAgentConfig({ OPENAI_API_KEY: "key" }).enabled).toBe(false);
    expect(loadAgentConfig(valid).enabled).toBe(true);
    expect(loadAgentConfig({ ...valid, OPENAI_API_KEY: " " }).enabled).toBe(false);
    expect(loadAgentConfig({ OPENAI_API_KEY: " key ", AGENT_MODEL: "model" })).toMatchObject({ enabled: true, apiKey: "key" });
    expect(loadAgentConfig({ ...valid, OPENAI_API_KEY: "  " }).apiKey).toBeUndefined();
    for (const value of [" 0 ", " FALSE ", " Off "]) {
      expect(loadAgentConfig({ ...valid, AGENT_ENABLED: value }).enabled).toBe(false);
    }
  });

  it("usa os limites padrão", () => {
    expect(loadAgentConfig(valid)).toMatchObject({
      maxBodyBytes: 16384, maxMessages: 12, maxInputChars: 1500,
      maxSteps: 4, maxOutputTokens: 600, timeoutMs: 30000,
      perIpPerMinute: 8, dailyCallBudget: 400, maxConcurrent: 3, trustedProxyHops: 1,
    });
  });

  it("aceita inteiros positivos e rejeita valores inválidos", () => {
    expect(loadAgentConfig({ ...valid, AGENT_MAX_MESSAGES: "25", TRUSTED_PROXY_HOPS: "2" })).toMatchObject({ maxMessages: 25, trustedProxyHops: 2 });
    expect(loadAgentConfig({ ...valid, AGENT_MAX_MESSAGES: "abc", AGENT_MAX_STEPS: "-1", TRUSTED_PROXY_HOPS: "0" })).toMatchObject({ maxMessages: 12, maxSteps: 4, trustedProxyHops: 1 });
  });
});
