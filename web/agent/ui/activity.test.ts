import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { createAgentTools } from "@/agent/tools";
import { activityLabels, toActivityItems, groupActivities, activitySummary } from "./activity";

describe("atividade", () => {
  it("cobre todas as ferramentas registradas", () => {
    const tools = createAgentTools({} as Parameters<typeof createAgentTools>[0], {} as Parameters<typeof createAgentTools>[1], { marketActions: true });
    expect(Object.keys(activityLabels).sort()).toEqual(Object.keys(tools).sort());
  });
  it.each(["input-streaming", "input-available"])("mostra ferramenta %s antes de qualquer texto", state => {
    const message = { role: "assistant", parts: [{ type: "tool-listFunds", toolCallId: "1", state }] } as unknown as UIMessage;
    expect(toActivityItems(message)).toEqual([{ id: "1", label: "Consultando fundos", state: "running", details: [] }]);
  });
  it("resume estados e apenas dados numéricos permitidos, sem erros ou raciocínio", () => {
    const message = { role: "assistant", parts: [
      { type: "reasoning", text: "segredo" },
      { type: "tool-listOffers", toolCallId: "1", state: "output-available", input: { fundIndex: 2, token: "segredo" }, output: { status: "ok", offers: [{}, {}, {}], message: "segredo" } },
      { type: "tool-listFunds", toolCallId: "2", state: "output-error", errorText: "segredo" },
    ] } as unknown as UIMessage;
    const items = toActivityItems(message);
    expect(items).toHaveLength(2);
    expect(items[0].details).toContain("BTCC");
    expect(items[0].details).toContain("3 ofertas encontradas");
    expect(items[1].state).toBe("error");
    expect(JSON.stringify(items)).not.toContain("segredo");
  });
});

it("agrupa ferramentas repetidas e resume as contagens", () => {
  const items = toActivityItems({ role: "assistant", parts: [0, 1, 2].map(i => ({ type: "tool-getWalletPosition", toolCallId: String(i), state: "output-available", input: { fundIndex: i } })) } as unknown as UIMessage);
  const groups = groupActivities(items);
  expect(groups).toHaveLength(1);
  expect(groups[0].label).toContain("3 fundos");
  expect(activitySummary(items, false)).toBe("Consultou 3 fontes");
  expect(activitySummary(items.slice(0, 1), false)).toBe("Consultando posição da carteira");
  expect(activitySummary(items, true)).toBe("Consultando…");
  expect(activityLabels.getWalletSummary).toBe("Consultando carteira");
});
