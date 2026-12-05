import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { createAgentTools } from "@/agent/tools";
import { testReadDeps } from "@/agent/tools/read/test-deps";
import { canRetry, errorMessage, isMarketProposalPart, messageToView, proposalIdOf, proposalIdsOf } from "./messages";

const parts = (value: unknown) => value as UIMessage["parts"];

it("mostra o cartão da carteira apenas após a consulta concluída", () => {
  const output = { usdBalance: "1", asOf: 0, funds: [] };
  expect(messageToView(parts([{ type: "tool-getWalletSummary", state: "output-available", output }]), new Set())).toEqual([{ type: "portfolio", data: output }]);
  expect(messageToView(parts([{ type: "tool-getWalletSummary", state: "input-available" }]), new Set())).toEqual([]);
});

it("mantém o registro de tools e o reconhecimento da UI sincronizados", () => {
  const names = Object.keys(createAgentTools(testReadDeps(), { route: "/" }, { marketActions: true })).filter(name => name.startsWith("propose") && name !== "proposeTransfer");
  expect(names.sort()).toEqual(["proposeAccept", "proposeBuy", "proposeCancel", "proposeSell"]);
  for (const name of names) expect(isMarketProposalPart({ type: `tool-${name}` })).toBe(true);
});

it("reconhece as quatro propostas de mercado concluídas", () => {
  const messages = [{ id: "m", role: "assistant", parts: [
    { type: "tool-proposeSell", toolCallId: "sell", state: "output-available", output: { status: "proposal" } },
    { type: "tool-proposeBuy", toolCallId: "buy", state: "output-available", output: { status: "proposal" } },
    { type: "tool-proposeCancel", toolCallId: "cancel", state: "output-available", output: { status: "proposal" } },
    { type: "tool-proposeAccept", toolCallId: "accept", state: "output-available", output: { status: "proposal" } },
    { type: "tool-proposeSell", toolCallId: "rejected", state: "output-available", output: { status: "rejected" } },
    { type: "tool-proposeCancel", toolCallId: "pending", state: "input-available" },
  ] }] as unknown as UIMessage[];
  expect(proposalIdsOf(messages)).toEqual(["sell", "buy", "cancel", "accept"].map(id => proposalIdOf("m", id)));
});

it("identifica apenas partes de proposta de mercado", () => {
  for (const tool of ["Sell", "Buy", "Cancel", "Accept"]) expect(isMarketProposalPart({ type: `tool-propose${tool}` })).toBe(true);
  expect(isMarketProposalPart({ type: "tool-proposeTransfer" })).toBe(false);
  expect(isMarketProposalPart({ type: "tool-listOffers" })).toBe(false);
});

it("identifica somente saídas de propostas e usa o mesmo id composto", () => {
  const messages = [{ id: "m:1", role: "assistant", parts: [
    { type: "tool-proposeTransfer", toolCallId: "c:1", state: "output-available", output: { status: "proposal", intent: {} } },
    { type: "tool-proposeTransfer", toolCallId: "c:2", state: "output-available", output: { status: "rejected" } },
    { type: "tool-proposeTransfer", toolCallId: "c:3", state: "input-available" },
    { type: "tool-previewTransfer", toolCallId: "c:4", state: "output-available", output: { status: "proposal" } },
  ] }] as unknown as UIMessage[];
  expect(proposalIdOf("m:1", "c:1")).toBe(JSON.stringify(["m:1", "c:1"]));
  expect(proposalIdsOf(messages)).toEqual([proposalIdOf("m:1", "c:1")]);
});
it("restaura propostas sem alterar texto e cartões de leitura", () => {
  const intent = { kind: "transfer", quantity: "1" }; const preview = { status: "ok" };
  expect(messageToView(parts([{ type: "text", text: "Olá" }, { type: "tool-previewTransfer", state: "output-available", output: preview }, { type: "tool-proposeTransfer", toolCallId: "c", state: "output-available", output: { status: "proposal", intent } }]), new Set(), { restored: true })).toEqual([
    { type: "text", segments: [{ type: "text", text: "Olá" }] }, { type: "preview", data: preview }, { type: "proposal", toolCallId: "c", intent, restored: true },
  ]);
});

describe("messageToView", () => {
  it.each(["proposeSell", "proposeBuy", "proposeCancel", "proposeAccept"])("mapeia %s e propaga restauração", tool => {
    const intent = { kind: "market" };
    const part = { type: `tool-${tool}`, toolCallId: "c", state: "output-available", output: { status: "proposal", intent } };
    expect(messageToView(parts([part]), new Set())).toEqual([{ type: "market-proposal", intent, toolCallId: "c" }]);
    expect(messageToView(parts([part]), new Set(), { restored: true })).toEqual([{ type: "market-proposal", intent, toolCallId: "c", restored: true }]);
    expect(messageToView(parts([{ ...part, output: { status: "rejected", reason: "Recusada." } }]), new Set())).toEqual([{ type: "text", segments: [{ type: "text", text: "Recusada." }] }]);
    expect(messageToView(parts([{ ...part, state: "output-error", errorText: "segredo" }]), new Set())).toEqual([{ type: "text", segments: [{ type: "text", text: "Não foi possível verificar." }] }]);
    expect(messageToView(parts([{ ...part, state: "input-available" }]), new Set())).toEqual([{ type: "market-loading" }]);
  });
  it("exibe somente a mensagem reconhecida de entrada inválida", () => {
    for (const tool of ["listOffers", "analyzeOffer", "previewTransfer", "getFundOverview"]) {
      for (const [message, expected] of [["Entrada inválida.", "Entrada inválida."], ["segredo", "Não foi possível verificar."]]) {
        expect(messageToView(parts([{ type: `tool-${tool}`, state: "output-available", output: { status: "unverified", message } }]), new Set())).toEqual([{ type: "text", segments: [{ type: "text", text: expected }] }]);
      }
    }
  });
  it("mapeia ferramentas de mercado, carregamento e falhas sanitizadas", () => {
    const ok = { status: "ok" };
    for (const [tool, type] of [["listOffers", "offers"], ["analyzeOffer", "offer-analysis"]]) {
      expect(messageToView(parts([{ type: `tool-${tool}`, state: "output-available", output: ok }]), new Set())).toEqual([{ type, data: ok }]);
      expect(messageToView(parts([{ type: `tool-${tool}`, state: "input-available" }]), new Set())).toEqual([{ type: "market-loading" }]);
      for (const part of [{ state: "output-error", errorText: "segredo" }, { state: "output-available", output: { status: "unverified" } }]) {
        expect(messageToView(parts([{ type: `tool-${tool}`, ...part }]), new Set())).toEqual([{ type: "text", segments: [{ type: "text", text: "Não foi possível verificar." }] }]);
      }
    }
  });
  it("apresenta propostas e recusas", () => {
    const intent = { kind: "transfer", quantity: "1" };
    expect(messageToView(parts([{ type: "tool-proposeTransfer", toolCallId: "chamada", state: "output-available", output: { status: "proposal", intent } }, { type: "tool-proposeTransfer", state: "output-available", output: { status: "rejected", reason: "Recusada." } }]), new Set())).toEqual([{ type: "proposal", intent, toolCallId: "chamada" }, { type: "text", segments: [{ type: "text", text: "Recusada." }] }]);
  });
  it("preserva texto inerte e identifica citações verificadas e inválidas", () => {
    expect(messageToView(parts([{ type: "text", text: "<script> [[src:A]] [[src:B]]" }]), new Set(["A"]))[0]).toEqual({ type: "text", segments: [
      { type: "text", text: "<script> " }, { type: "cite", id: "A", valid: true }, { type: "text", text: " " }, { type: "cite", id: "B", valid: false },
    ] });
  });
  it("converte saídas de tools e não apresenta falhas como verificadas", () => {
    const preview = { status: "ok", allowed: true, lines: [], failures: [] };
    const fund = { name: "Fundo" };
    expect(messageToView(parts([{ type: "tool-previewTransfer", state: "output-available", output: preview }, { type: "tool-getFundOverview", state: "output-available", output: fund }, { type: "tool-previewTransfer", state: "output-available", output: { status: "unverified" } }]), new Set())).toEqual([
      { type: "preview", data: preview }, { type: "fund", data: fund }, { type: "text", segments: [{ type: "text", text: "Não foi possível verificar." }] },
    ]);
  });
});

describe("errorMessage", () => {
  it.each([
    ["AGENT_OFF", "O assistente está indisponível agora; o restante da demo continua funcionando."],
    ["RATE_LIMITED", "Muitas solicitações. Aguarde um pouco e tente de novo."],
    ["BUDGET_DAILY", "O limite diário do assistente foi atingido. Tente novamente mais tarde."],
    ["BUSY", "O assistente está ocupado. Tente novamente em instantes."],
    ["UPSTREAM", "O serviço de IA está indisponível. Tente novamente em instantes."],
    ["TOO_LARGE", "A conversa ficou longa demais. Comece uma conversa nova com uma pergunta mais curta."],
    ["BAD_REQUEST", "Não consegui enviar essa mensagem. Reescreva a pergunta e tente de novo."],
    ["FORBIDDEN_ORIGIN", "Este endereço não tem permissão para usar o assistente."],
  ])("mapeia %s", (code, expected) => {
    expect(errorMessage(new Error(JSON.stringify({ code })))).toBe(expected);
  });
  it("distingue falha de rede e erro desconhecido", () => {
    expect(errorMessage(new TypeError("Failed to fetch"))).toMatch(/conexão/i);
    expect(errorMessage(new Error("outro"))).toMatch(/resposta/i);
  });
  it.each([["TOO_LARGE", false], ["FORBIDDEN_ORIGIN", false], ["AGENT_OFF", false], ["BAD_REQUEST", true], ["RATE_LIMITED", true], ["BUDGET_DAILY", true], ["BUSY", true], ["UPSTREAM", true], ["OUTRO", true]])("define retry para %s", (code, expected) => {
    expect(canRetry(new Error(JSON.stringify({ code })))).toBe(expected);
  });
  it("permite retry de falha de rede e erro desconhecido", () => {
    expect(canRetry(new TypeError("Failed to fetch"))).toBe(true);
    expect(canRetry(new Error("outro"))).toBe(true);
  });
});

it("encaminha o retrato dos resultados de mercado sem descartar campos", () => {
  const output = { status: "ok", cambio: { taxaE6: "5000000", fonteTs: 1796250607, estado: "atual" }, reference: { navBrl: "R$ 5,00" }, offers: [] };
  expect(messageToView(parts([{ type: "tool-listOffers", state: "output-available", output }]), new Set(), { restored: true })).toEqual([{ type: "offers", data: output }]);
});

it("marca como antigo o texto do modelo que vem depois de um cartão de proposta", () => {
  const card = { type: "tool-proposeSell", toolCallId: "c", state: "output-available", output: { status: "proposal", intent: { kind: "market" } } };
  const view = (text: string) => messageToView(parts([card, { type: "text", text }]), new Set(["rule.x"]));
  expect(view("Vale a carência [[src:rule.x]].")[1]).toMatchObject({ type: "text", afterProposal: true });
  expect(messageToView(parts([{ type: "text", text: "Vou preparar." }, card]), new Set())[0]).not.toHaveProperty("afterProposal");
});
