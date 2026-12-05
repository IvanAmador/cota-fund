import type { UIMessage } from "ai";
import { fundLabel } from "@/lib/funds";

export const activityLabels = {
  proposeTransfer: "Preparando transferência", searchKnowledge: "Buscando na base de regras", getSnippet: "Consultando fonte",
  previewTransfer: "Verificando transferência", getFundOverview: "Consultando fundo", listFunds: "Consultando fundos",
  getWalletPosition: "Consultando posição da carteira", getWalletSummary: "Consultando carteira", getDeployedContracts: "Consultando contratos",
  listOffers: "Lendo o mercado", analyzeOffer: "Analisando oferta", proposeSell: "Preparando venda",
  proposeBuy: "Preparando compra", proposeCancel: "Preparando cancelamento", proposeAccept: "Preparando aceite",
} satisfies Record<keyof ReturnType<typeof import("@/agent/tools").createAgentTools>, string>;

export type ActivityItem = { id: string; label: string; state: "running" | "done" | "error" | "approval"; details: string[] };
export function toActivityItems(message: UIMessage): ActivityItem[] {
  if (message.role !== "assistant") return [];
  return message.parts.flatMap(part => {
    if (!part.type.startsWith("tool-")) return [];
    const name = part.type.slice(5) as keyof typeof activityLabels;
    if (!(name in activityLabels)) return [];
    const p = part as { toolCallId: string; state: string; input?: unknown; output?: unknown };
    const unsuccessful = p.output && typeof p.output === "object" && "status" in p.output && (p.output.status === "unverified" || p.output.status === "rejected");
    const state = p.state === "output-error" || p.state === "output-denied" || unsuccessful ? "error" : p.state === "output-available" ? "done" : p.state.startsWith("approval-") ? "approval" : "running";
    const details: string[] = [];
    if (p.input && typeof p.input === "object") {
      const input = p.input as Record<string, unknown>;
      for (const [key, label] of [["fundIndex", "Fundo"], ["quantity", "Quantidade"], ["qty", "Quantidade"], ["priceUsd6", "Preço"], ["price", "Preço"]]) {
        const value = input[key];
        if ((typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) && value.length <= 30) || (typeof value === "number" && Number.isFinite(value) && value >= 0)) details.push(key === "fundIndex" && Number.isSafeInteger(Number(value)) ? fundLabel(Number(value)) : `${label}: ${value}`);
      }
    }
    if (state === "done" && name === "listOffers" && p.output && typeof p.output === "object" && "offers" in p.output && Array.isArray(p.output.offers)) details.push(`${p.output.offers.length} ofertas encontradas`);
    if (state === "done" && name.startsWith("propose")) details.push("Proposta preparada");
    return [{ id: p.toolCallId, label: activityLabels[name], state, details }];
  });
}

export function groupActivities(items: ActivityItem[]): ActivityItem[] {
  const groups = new Map<string, ActivityItem & { count: number }>();
  for (const item of items) {
    const existing = groups.get(item.label);
    if (!existing) groups.set(item.label, { ...item, details: [...item.details], count: 1 });
    else {
      existing.count++;
      existing.details.push(...item.details.filter(detail => !existing.details.includes(detail)));
      if (item.state === "error" || (item.state === "running" && existing.state !== "error") || (item.state === "approval" && existing.state === "done")) existing.state = item.state;
    }
  }
  return [...groups.values()].map(({ count, ...item }) => ({ ...item, label: count > 1 ? `${item.label} · ${count} ${item.label === activityLabels.getWalletPosition ? "fundos" : "vezes"}` : item.label }));
}

export function activitySummary(items: ActivityItem[], active: boolean): string {
  if (active) return "Consultando…";
  return items.length === 1 ? items[0].label : `Consultou ${items.length} fontes`;
}
