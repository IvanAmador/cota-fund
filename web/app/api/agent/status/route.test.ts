import { describe, expect, it } from "vitest";
import { agentStatus } from "./status";
import { GET } from "./route";

describe("agentStatus", () => {
  it("expõe somente o estado habilitado", () => {
    expect(agentStatus({ enabled: true })).toEqual({ enabled: true });
    expect(agentStatus({ enabled: false })).toEqual({ enabled: false });
  });
  it("desabilita cache da resposta", () => {
    expect(GET().headers.get("cache-control")).toBe("no-store");
  });
});
