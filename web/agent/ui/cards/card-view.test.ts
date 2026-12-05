import { describe, expect, it } from "vitest";
import { restoredProposalState } from "./card-view";

it("restaura somente propostas com envio registrado", () => {
  const idle = { state: { phase: "idle" as const }, consumed: false, locked: false, entries: [] };
  expect(restoredProposalState([idle])).toBe(false);
  expect(restoredProposalState([{ ...idle, consumed: true }])).toBe(true);
  expect(restoredProposalState([{ ...idle, state: { phase: "pending", hash: "0x12" } }])).toBe(true);
  expect(restoredProposalState([{ ...idle, entries: [{ id: "0x12", hash: "0x12", label: "Envio", status: "pending" }] }])).toBe(true);
});
import { abbreviateAddress, formatCountdown, proposalStatusView, proposalTitle, ruleListMode, restoredProposalView } from "./card-view";
import type { ProposalState } from "../proposal-machine";
import { analysisVerdict, emptyOffersMessage, offerPremiumLabel, offerRowTone, quoteFromSerialized } from "./card-view";
import type { OfferView, AnalyzeOfferResult } from "@/agent/tools/read/market";
import { approvalNotice, marketTitle, stepStatusView } from "./card-view";
import type { MarketIntent } from "@/agent/guards/intent";
import { acceptanceView, marketOverallStatusView } from "./card-view";
import { explain } from "@/lib/explain";

it("apresenta o estado geral dos passos de mercado", () => {
  for (const phase of ["failed", "reverted", "stale"] as const) {
    expect(marketOverallStatusView(true, true, null, [{ phase }])).toEqual({ label: "Não concluída", variant: "bloqueado" });
  }
  expect(marketOverallStatusView(true, true, null, [{ phase: "success" }])).toEqual({ label: "Concluída", variant: "permitido" });
  expect(marketOverallStatusView(true, true, 0, [{ phase: "ready" }])).toEqual({ label: "Aguardando você", variant: "pendente" });
  expect(marketOverallStatusView(true, true, 1, [{ phase: "success", sent: true }, { phase: "ready" }])).toEqual({ label: "Em andamento", variant: "pendente" });
  expect(marketOverallStatusView(true, true, 0, [{ phase: "ready" }], true)).toEqual({ label: "Expirada", variant: "desatualizado" });
  expect(marketOverallStatusView(false, true, 0, [{ phase: "stale" }])).toEqual({ label: "Substituída", variant: "desatualizado" });
  expect(marketOverallStatusView(false, true, null, [{ phase: "success" }])).toEqual({ label: "Concluída", variant: "permitido" });
  expect(marketOverallStatusView(false, true, 0, [{ phase: "pending", sent: true }])).toEqual({ label: "Em andamento", variant: "pendente" });
  expect(marketOverallStatusView(false, true, null, [{ phase: "failed", sent: true }])).toEqual({ label: "Não concluída", variant: "bloqueado" });
  expect(marketOverallStatusView(true, true, null, [{ phase: "stale", message: "Proposta expirada, peça de novo." }])).toEqual({ label: "Expirada", variant: "desatualizado" });
});

it("apresenta a cotação e os limites originais do aceite", () => {
  const view = acceptanceView({ symbol: "F", navUsd6: "1", quantity: "2", priceUsd6: "10000000", spreadUsd6: "1000000", penaltyUsd6: "2000000", buyerPaysUsd6: "21000000", sellerReceivesUsd6: "18000000" }, { id: "1", maxBuyerPays: "22000000", minSellerReceives: "17000000" });
  expect(view?.rows.find(row => row.label === "Comprador paga")?.value).toBe(21000000n);
  expect(view?.limits).toEqual(["Paga no máximo US$ 22,00", "Recebe no mínimo US$ 17,00"]);
});

it("apresenta a recusa por carência no estado do passo", () => {
  const state: ProposalState = { phase: "failed", sent: true, hash: "0x12", message: explain(4, 60n).mensagem };
  expect(stepStatusView(state, false).label).toBe("Falhou");
  expect(state.message).toContain("carência");
});

describe("visão de propostas de mercado", () => {
  const intent: MarketIntent = { kind: "market", op: "sell", chainId: 84532, fundIndex: 0, from: "0x0000000000000000000000000000000000000001", steps: [], summary: { symbol: "CBC", navUsd6: "20140000", quantity: "5", priceUsd6: "20140000" }, plannedAt: 1 };
  it("apresenta venda e cancelamento sem usar o NAV sentinela", () => {
    expect(marketTitle(intent)).toBe("Vender 5 CBC a US$ 20,14 por cota");
    expect(marketTitle({ ...intent, op: "cancel", summary: { symbol: "CBC", navUsd6: "0", orderId: "12" } })).toBe("Cancelar oferta #12");
  });
  it("apresenta estados e distingue passo dispensado de confirmado", () => {
    expect(stepStatusView({ phase: "idle" }, true)).toEqual({ label: "Bloqueado", variant: "bloqueado" });
    expect(stepStatusView({ phase: "ready" }, false)).toEqual({ label: "Pronto", variant: "permitido" });
    expect(stepStatusView({ phase: "pending", sent: true }, false)).toEqual({ label: "Enviado", variant: "pendente" });
    expect(stepStatusView({ phase: "failed" }, false)).toEqual({ label: "Falhou", variant: "bloqueado" });
    expect(stepStatusView({ phase: "success", message: "Dispensado" }, false)).toEqual({ label: "Dispensado", variant: "permitido" });
    expect(stepStatusView({ phase: "success", sent: true }, true)).toEqual({ label: "Confirmado", variant: "permitido" });
  });
  it("explica a soma de autorizações quando necessária", () => {
    expect(approvalNotice({ ...intent.summary, approvalAmount: "12", approvalToken: "cotas" })).toBe("Autoriza 12 cotas ao mercado; o valor soma as suas outras ofertas abertas.");
    expect(approvalNotice({ ...intent.summary, approvalAmount: "25000000", approvalToken: "tUSD" })).toBe("Autoriza US$ 25,00 ao mercado; o valor soma as suas outras ofertas abertas.");
    expect(approvalNotice({ ...intent.summary, approvalAmount: "1", approvalToken: "cotas" })).toContain("Autoriza 1 cota ao mercado");
    expect(approvalNotice(intent.summary)).toBeNull();
  });
});

describe("apresentação do mercado", () => {
  const offer: OfferView = { id: "1", fundIndex: 0, side: "venda", qty: "2", priceUsd6: "1000000", premiumBps: 30, inBand: true, expiresAt: 1, state: "Aberta", lastRefusal: null, makerIsYou: false };
  const result: Extract<AnalyzeOfferResult, { status: "ok" }> = { status: "ok", asOf: 0, offer, quote: null, quoteFor: null, yourRole: "comprador", firstRefusal: null, checks: [], wouldSettle: true, nextSteps: [] };
  it("formata sinal e arredondamento do ágio", () => {
    expect(offerPremiumLabel(0)).toBe("0% (igual ao NAV)");
    expect(offerPremiumLabel(30)).toBe("0,3% acima");
    expect(offerPremiumLabel(36)).toBe("0,4% acima");
    expect(offerPremiumLabel(-210)).toBe("2,1% abaixo");
  });
  it("não permite oferta fora da banda ou com recusa", () => {
    expect(offerRowTone(offer)).toBe("pendente");
    expect(offerRowTone({ ...offer, inBand: false })).toBe("bloqueado");
    expect(offerRowTone({ ...offer, lastRefusal: { code: 1, name: "recusa" } })).toBe("bloqueado");
    expect(offerRowTone({ ...offer, state: "Expirada" })).toBe("desatualizado");
  });
  it("distingue aceite, recusa, ausência de carteira e conclusão indisponível", () => {
    expect(analysisVerdict(result)).toEqual({ label: "Seria aceita agora", tone: "permitido" });
    expect(analysisVerdict({ ...result, wouldSettle: false, firstRefusal: { key: "COMPLIANCE", message: "carência" } })).toEqual({ label: "Seria recusada", tone: "bloqueado", detail: "carência" });
    expect(analysisVerdict({ ...result, wouldSettle: false, takerApproval: "tUSD", firstRefusal: { key: "FUNDS_ALLOWANCE", message: "x" } })).toMatchObject({ label: "Falta sua autorização", tone: "pendente" });
    expect(analysisVerdict({ ...result, wouldSettle: null })).toEqual({ label: "Não foi possível concluir", tone: "pendente" });
    expect(analysisVerdict({ ...result, yourRole: "sem carteira", wouldSettle: null })).toEqual({ label: "Sem carteira ativa", tone: "pendente" });
  });
  it("ignora recusa histórica no veredito atual", () => {
    expect(analysisVerdict({ ...result, offer: { ...offer, lastRefusal: { code: 7, name: "PAUSED" } }, checks: [{ key: "PAUSED", state: "ok", message: "Verificação concluída." }] })).toEqual({ label: "Seria aceita agora", tone: "permitido" });
  });
  it("informa a janela vazia e preserva a ressalva", () => {
    expect(emptyOffersMessage(null)).toBe("Nenhuma oferta aberta na janela consultada.");
    expect(emptyOffersMessage("possível existirem ofertas mais antigas fora da janela")).toBe("Nenhuma oferta aberta na janela consultada. possível existirem ofertas mais antigas fora da janela");
  });
  it("converte cotação decimal e rejeita valores inválidos", () => {
    const quote = { grossUsd6: "1", spreadUsd6: "2", penaltyUsd6: "3", buyerPaysUsd6: "4", sellerReceivesUsd6: "5", treasuryUsd6: "6" };
    expect(quoteFromSerialized(quote)).toEqual({ gross: 1n, spread: 2n, penalty: 3n, buyerPays: 4n, sellerReceives: 5n, treasuryAmount: 6n });
    expect(quoteFromSerialized({ ...quote, grossUsd6: "1.5" })).toBeNull();
    expect(quoteFromSerialized({ ...quote, spreadUsd6: "-1" })).toBeNull();
  });
});

describe("apresentação da proposta", () => {
  it("apresenta proposta restaurada sem ações", () => {
    expect(restoredProposalView().message).toContain("Confira o histórico");
  });
  const base = { consumed: false, active: true, expired: false, locked: false, hasFailure: false, keyMatches: true };
  it.each([
    ["idle", "Simulando", "pendente"], ["simulating", "Simulando", "pendente"],
    ["ready", "Pronta", "permitido"], ["sending", "Enviando", "pendente"],
    ["pending", "Enviando", "pendente"], ["success", "Confirmada", "permitido"],
    ["reverted", "Revertida", "bloqueado"], ["failed", "Falhou", "bloqueado"],
    ["stale", "Desatualizada", "desatualizado"],
  ] as const)("mapeia %s", (phase, label, variant) => {
    expect(proposalStatusView({ ...base, phase })).toEqual({ label, variant });
  });
  it("prioriza substituição e expiração, preservando recibos consumidos", () => {
    expect(proposalStatusView({ ...base, phase: "ready", active: false, expired: true })).toEqual({ label: "Substituída", variant: "desatualizado" });
    expect(proposalStatusView({ ...base, phase: "stale", expired: true })).toEqual({ label: "Expirada", variant: "desatualizado" });
    expect(proposalStatusView({ ...base, phase: "success", consumed: true, active: false, expired: true })).toEqual({ label: "Confirmada", variant: "permitido" });
  });
  it("ajusta o selo para bloqueio e conta alterada", () => {
    expect(proposalStatusView({ ...base, phase: "ready", locked: true })).toEqual({ label: "Enviando", variant: "pendente" });
    for (const phase of ["idle", "ready"] as const) expect(proposalStatusView({ ...base, phase, keyMatches: false })).toEqual({ label: "Desatualizada", variant: "desatualizado" });
    expect(proposalStatusView({ ...base, phase: "ready", active: false, locked: true })).toEqual({ label: "Substituída", variant: "desatualizado" });
  });
  it("mantém o estado da fase com falha informada", () => {
    for (const phase of ["idle", "simulating", "ready", "sending", "pending", "success", "reverted", "failed", "stale"] as ProposalState["phase"][]) {
      expect(proposalStatusView({ ...base, phase, hasFailure: true })).toEqual(proposalStatusView({ ...base, phase }));
    }
  });
  it("distingue carregamento, linhas e leitura indisponível", () => {
    const input = { phase: "idle" as ProposalState["phase"], active: true, keyMatches: true, chainMatches: true, consumed: false, locked: false, hasRows: false };
    expect(ruleListMode(input)).toBe("loading");
    expect(ruleListMode({ ...input, phase: "simulating" })).toBe("loading");
    for (const change of [{ active: false }, { keyMatches: false }, { chainMatches: false }, { consumed: true }, { locked: true }]) {
      expect(ruleListMode({ ...input, ...change })).toBe("unavailable");
    }
    for (const phase of ["ready", "sending", "pending", "success", "reverted", "failed", "stale"] as ProposalState["phase"][]) {
      expect(ruleListMode({ ...input, phase })).toBe("unavailable");
      expect(ruleListMode({ ...input, phase, hasRows: true })).toBe("rows");
    }
    expect(ruleListMode({ ...input, hasRows: true })).toBe("rows");
    expect(ruleListMode({ ...input, phase: "simulating", hasRows: true })).toBe("rows");
  });
  it("formata título, tempo e endereço", () => {
    expect(proposalTitle("1", "Fundo A")).toBe("Enviar 1 cota do Fundo A");
    expect(proposalTitle("2", "Fundo A")).toBe("Enviar 2 cotas do Fundo A");
    expect(formatCountdown(60000, 12000)).toBe("0:48");
    expect(formatCountdown(125000, 0)).toBe("2:05");
    expect(formatCountdown(0, 1000)).toBe("0:00");
    expect(abbreviateAddress("0x1234567890abcdef")).toBe("0x1234…cdef");
  });
});

import { confirmLabel, stepHeading } from "./card-view";

describe("numeração dos passos", () => {
  it("um passo só não é numerado", () => {
    expect(confirmLabel(0, 1)).toBe("Confirmar");
    expect(stepHeading(0, 1, "Criar oferta de venda")).toBe("Criar oferta de venda");
  });
  it("dois ou mais passos mantêm a numeração", () => {
    expect(confirmLabel(1, 2)).toBe("Confirmar passo 2");
    expect(stepHeading(0, 2, "Aprovar cotas")).toBe("1 de 2 — Aprovar cotas");
  });
  it("passo que espera o anterior fica neutro", () => {
    expect(stepStatusView({ phase: "idle" }, true, 1)).toEqual({ label: "Aguarda o passo 1", variant: "neutro" });
    expect(stepStatusView({ phase: "success", sent: true }, true, 1)).toEqual({ label: "Confirmado", variant: "permitido" });
    expect(stepStatusView({ phase: "idle" }, true)).toEqual({ label: "Bloqueado", variant: "bloqueado" });
  });
});

import { analysisHeadline, analysisSummary, formatGas, marketTotal, offersCount, previewTitle, sourceLabel } from "./card-view";

describe("textos dos cartões revisados", () => {
  it("conta ofertas no singular e no plural", () => {
    expect(offersCount(0)).toBe("Nenhuma oferta aberta.");
    expect(offersCount(1)).toBe("1 oferta aberta.");
    expect(offersCount(3)).toBe("3 ofertas abertas.");
  });
  it("identifica a prévia e a fonte", () => {
    expect(previewTitle("1", "CBC", "Carlos")).toBe("1 cota de CBC → Carlos");
    expect(sourceLabel("rule.carencia-cumprida", { name: "Carência cumprida" })).toBe("Regra: Carência cumprida");
    expect(sourceLabel("rule.carencia-cumprida")).toBe("Regra: carencia cumprida");
    expect(sourceLabel("risk.qualquer", { name: "frase longa" })).toBe("Risco conhecido da demo");
  });
  it("nunca mostra gás como zero", () => {
    expect(formatGas(685512000000n, "ETH")).toBe("≈ 0,00000069 ETH");
  });
  it("resume a análise a partir do papel", () => {
    const quote = { gross: 10n, spread: 1n, penalty: 2n, buyerPays: 11n, sellerReceives: 8n, treasuryAmount: 3n };
    expect(analysisHeadline("comprador", quote)).toEqual({ label: "Você pagaria", value: 11n });
    expect(analysisHeadline("vendedor", quote)).toEqual({ label: "Você receberia", value: 8n });
    expect(analysisSummary([{ key: "a", state: "ok", message: "" }, { key: "b", state: "falhou", message: "" }])).toBe("1 de 2 verificações ok");
  });
  it("destaca o total conforme a operação", () => {
    const summary = { symbol: "CBC", navUsd6: "1", quantity: "2", priceUsd6: "10000000", buyerPaysUsd6: "20200000" };
    expect(marketTotal("sell", summary, null, null)?.usd6).toBe(20000000n);
    expect(marketTotal("buy", summary, null, null)?.usd6).toBe(20200000n);
    expect(marketTotal("accept", summary, "Vendedor", { maxBuyerPays: 5n, minSellerReceives: 4n })).toEqual({ label: "Você recebe no mínimo", usd6: 4n });
    expect(marketTotal("accept", summary, null, { maxBuyerPays: 5n, minSellerReceives: 4n })).toBeNull();
    expect(marketTotal("cancel", summary, null, null)).toBeNull();
  });
});
