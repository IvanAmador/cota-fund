import type { AgentConfig } from "@/agent/config";
export function agentStatus(config: Pick<AgentConfig, "enabled">) { return { enabled: config.enabled }; }
