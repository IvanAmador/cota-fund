import type { UIMessage } from "ai";
import { parseCitations, type Segment } from "@/agent/citations";
import type { PreviewResult } from "@/agent/tools/read/preview";
import type { MarketIntent, SerializedIntent } from "@/agent/guards/intent";
import type { ListOffersResult, AnalyzeOfferResult } from "@/agent/tools/read/market";

export type ViewBlock = { type: "text"; segments: Segment[]; afterProposal?: boolean } | { type: "preview"; data: PreviewResult } | { type: "fund"; data: unknown } | { type: "portfolio"; data: unknown } | { type: "proposal"; intent: SerializedIntent; toolCallId: string; restored?: boolean } | { type: "market-proposal"; intent: MarketIntent; toolCallId: string; restored?: boolean } | { type: "offers"; data: Extract<ListOffersResult, { status: "ok" }> } | { type: "offer-analysis"; data: Extract<AnalyzeOfferResult, { status: "ok" }> } | { type: "market-loading" };
const MARKET_PROPOSAL_TOOL_TYPES = ["tool-proposeSell", "tool-proposeBuy", "tool-proposeCancel", "tool-proposeAccept"] as const;
type MarketProposalPart = Extract<UIMessage["parts"][number], { type: `tool-${string}` }> & { type: typeof MARKET_PROPOSAL_TOOL_TYPES[number] };
export function isMarketProposalPart(part: { type: string }): part is MarketProposalPart {
  return (MARKET_PROPOSAL_TOOL_TYPES as readonly string[]).includes(part.type);
}
export function proposalIdOf(messageId: string, toolCallId: string): string { return JSON.stringify([messageId, toolCallId]); }
export function proposalIdsOf(messages: UIMessage[]): string[] {
  return messages.flatMap(message => message.parts.flatMap(part =>
    (part.type === "tool-proposeTransfer" || isMarketProposalPart(part)) && part.state === "output-available" && part.output && typeof part.output === "object" && "status" in part.output && part.output.status === "proposal" && typeof part.toolCallId === "string"
      ? [proposalIdOf(message.id, part.toolCallId)] : []));
}
function unverifiedMessage(output: unknown): string {
  return output && typeof output === "object" && "message" in output && output.message === "Entrada inválida." ? "Entrada inválida." : "Não foi possível verificar.";
}
export function messageToView(parts: UIMessage["parts"], retrievedIds: ReadonlySet<string>, opts?: { restored?: boolean }): ViewBlock[] {
  const blocks: ViewBlock[] = [];
  let hasProposal = false;
  for (const part of parts) {
    if (part.type === "text") {
      // Depois de um cartão de proposta o estado muda; o texto do modelo fica marcado como dito na criação.
      blocks.push({ type: "text", segments: parseCitations(part.text, retrievedIds), ...(hasProposal && part.text.trim() ? { afterProposal: true } : {}) });
    }
    else if (part.type === "tool-listOffers" || part.type === "tool-analyzeOffer") {
      if (part.state === "output-available") {
        const output = part.output;
        if (output && typeof output === "object" && "status" in output && output.status === "ok") {
          if (part.type === "tool-listOffers") blocks.push({ type: "offers", data: output as Extract<ListOffersResult, { status: "ok" }> });
          else blocks.push({ type: "offer-analysis", data: output as Extract<AnalyzeOfferResult, { status: "ok" }> });
        } else blocks.push({ type: "text", segments: [{ type: "text", text: unverifiedMessage(output) }] });
      } else if (part.state === "output-error") blocks.push({ type: "text", segments: [{ type: "text", text: "Não foi possível verificar." }] });
      else blocks.push({ type: "market-loading" });
    }
    else if (isMarketProposalPart(part)) {
      if (part.state === "output-available") {
        const output = part.output as { status?: string; intent?: MarketIntent; reason?: string } | undefined;
        if (output?.status === "proposal" && output.intent) hasProposal = true;
        if (output?.status === "proposal" && output.intent) blocks.push({ type: "market-proposal", intent: output.intent, toolCallId: part.toolCallId, ...(opts?.restored ? { restored: true } : {}) });
        else if (output?.status === "rejected") blocks.push({ type: "text", segments: [{ type: "text", text: output.reason ?? "Não foi possível verificar." }] });
        else blocks.push({ type: "text", segments: [{ type: "text", text: unverifiedMessage(output) }] });
      } else if (part.state === "output-error") blocks.push({ type: "text", segments: [{ type: "text", text: "Não foi possível verificar." }] });
      else blocks.push({ type: "market-loading" });
    }
    else if (part.type === "tool-proposeTransfer" && part.state === "output-available") {
      const output = part.output as { status?: string; intent?: SerializedIntent; reason?: string } | undefined;
      if (output?.status === "proposal" && output.intent) hasProposal = true;
      if (output?.status === "proposal" && output.intent) blocks.push({ type: "proposal", intent: output.intent, toolCallId: part.toolCallId, ...(opts?.restored ? { restored: true } : {}) });
      else if (output?.status === "rejected") blocks.push({ type: "text", segments: [{ type: "text", text: output.reason ?? "Não foi possível verificar." }] });
    }
    else if ((part.type === "tool-previewTransfer" || part.type === "tool-getFundOverview" || part.type === "tool-getWalletSummary") && part.state === "output-available") {
      const output = part.output;
      if (output && typeof output === "object" && "status" in output && output.status === "unverified") blocks.push({ type: "text", segments: [{ type: "text", text: unverifiedMessage(output) }] });
      else if (part.type === "tool-previewTransfer") blocks.push({ type: "preview", data: output as PreviewResult });
      else blocks.push({ type: part.type === "tool-getWalletSummary" ? "portfolio" : "fund", data: output });
    }
  }
  return blocks;
}
export function errorCode(error: unknown): string | undefined {
  const obj = error && typeof error === "object" ? error as { message?: unknown; responseBody?: unknown; code?: unknown } : undefined;
  for (const value of [obj?.responseBody, obj?.message, error]) {
    if (typeof value === "string") { try { const parsed: unknown = JSON.parse(value); if (parsed && typeof parsed === "object" && "code" in parsed && typeof parsed.code === "string") return parsed.code; } catch {} }
  }
  return typeof obj?.code === "string" ? obj.code : undefined;
}
export function errorMessage(error: unknown): string {
  const messages: Record<string, string> = {
    AGENT_OFF: "O assistente está indisponível agora; o restante da demo continua funcionando.",
    RATE_LIMITED: "Muitas solicitações. Aguarde um pouco e tente de novo.",
    BUDGET_DAILY: "O limite diário do assistente foi atingido. Tente novamente mais tarde.",
    BUSY: "O assistente está ocupado. Tente novamente em instantes.",
    UPSTREAM: "O serviço de IA está indisponível. Tente novamente em instantes.",
    TOO_LARGE: "A conversa ficou longa demais. Comece uma conversa nova com uma pergunta mais curta.",
    BAD_REQUEST: "Não consegui enviar essa mensagem. Reescreva a pergunta e tente de novo.",
    FORBIDDEN_ORIGIN: "Este endereço não tem permissão para usar o assistente.",
  };
  const code = errorCode(error);
  if (code && messages[code]) return messages[code];
  if (error instanceof TypeError || (error instanceof Error && /failed to fetch|network|fetch failed/i.test(error.message))) return "Falha de conexão. Verifique sua rede e tente de novo.";
  return "Não foi possível obter uma resposta do assistente.";
}
export function canRetry(error: unknown): boolean {
  return !["AGENT_OFF", "TOO_LARGE", "FORBIDDEN_ORIGIN"].includes(errorCode(error) ?? "");
}
