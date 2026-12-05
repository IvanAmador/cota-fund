import { comReais } from "./read/cambio";
import type { Cotacao } from "@/lib/cambio/types";
import { tool } from "ai";
import { z } from "zod";
import type { Address } from "viem";
import type { AgentContext } from "@/agent/guards/request-validation";
import type { ReadDeps } from "./read/deps";
import { previewTransferTool } from "./read/preview";
import { getFundOverviewTool } from "./read/overview";
import { listFundsTool } from "./read/funds";
import { getWalletPositionTool } from "./read/wallet";
import { getWalletSummaryTool } from "./read/wallet-summary";
import { getDeployedContractsTool } from "./read/deployed";
import { listOffersTool, analyzeOfferTool } from "./read/market";
import { searchKnowledge } from "./knowledge/search";
import { getSnippet } from "./knowledge/snippet";
import { proposeTransferTool } from "./propose/transfer";
import { marketOfferSchema, proposeAcceptTool, proposeBuyTool, proposeCancelTool, proposeSellTool } from "./propose/market";

const fundIndex = z.number().int().min(0);
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
export function createAgentTools(deps: ReadDeps, ctx: AgentContext, opts?: { marketActions?: boolean; cambio?: () => Cotacao }) {
  const reais = <T>(nome: "getWalletSummary" | "getFundOverview" | "listOffers" | "analyzeOffer", resultado: T): T => opts?.cambio ? comReais(nome, resultado, opts.cambio()) : resultado;
  const retrieved = new Set<string>();
  return {
    proposeTransfer: tool({ description: "Propõe uma transferência para confirmação pela pessoa.", inputSchema: z.object({ fundIndex, to: z.string(), quantity: z.string() }).strict(), execute: async input => proposeTransferTool(deps, ctx, input) }),
    searchKnowledge: tool({ description: "Busca fontes do projeto.", inputSchema: z.object({ query: z.string() }).strict(), execute: async ({ query }) => { const chunks = searchKnowledge(query); chunks.forEach(chunk => retrieved.add(chunk.id)); return chunks; } }),
    getSnippet: tool({ description: "Detalha uma fonte recuperada.", inputSchema: z.object({ id: z.string() }).strict(), execute: async ({ id }) => getSnippet(id, retrieved) }),
    previewTransfer: tool({ description: "Consulta a prévia de transferência do contrato.", inputSchema: z.object({ fundIndex, to: address, quantity: z.string() }).strict(), execute: async input => ctx.address ? previewTransferTool(deps, { ...input, from: ctx.address as Address, to: input.to as Address }) : { status: "unverified" as const, message: "Informe a carteira ativa" } }),
    getFundOverview: tool({ description: "Consulta dados públicos do fundo.", inputSchema: z.object({ fundIndex: fundIndex.optional() }).strict(), execute: async input => reais("getFundOverview", await getFundOverviewTool(deps, input)) }),
    listFunds: tool({ description: "Lista os fundos disponíveis e seus índices.", inputSchema: z.object({}).strict(), execute: async () => listFundsTool(deps) }),
    getWalletPosition: tool({ description: "Consulta posição de uma carteira.", inputSchema: z.object({ fundIndex, address: address.optional() }).strict(), execute: async input => { const who = input.address ?? ctx.address; return who ? getWalletPositionTool(deps, { fundIndex: input.fundIndex, address: who as Address }) : { status: "unverified" as const, message: "Informe a carteira ativa" }; } }),
    getWalletSummary: tool({ description: "Consulta saldo tUSD e posições em todos os fundos da carteira.", inputSchema: z.object({ address: address.optional() }).strict(), execute: async input => { const who = input.address ?? ctx.address; return who ? reais("getWalletSummary", await getWalletSummaryTool(deps, { address: who as Address })) : { status: "unverified" as const }; } }),
    getDeployedContracts: tool({ description: "Lista contratos implantados.", inputSchema: z.object({}).strict(), execute: async () => getDeployedContractsTool() }),
    listOffers: tool({ description: "Consulta ofertas do mercado.", inputSchema: z.object({ fundIndex, side: z.enum(["venda", "compra"]).optional() }).strict(), execute: async input => reais("listOffers", await listOffersTool(deps, ctx, input)) }),
    analyzeOffer: tool({ description: "Analisa uma oferta do mercado.", inputSchema: z.object({ fundIndex, id: z.string().regex(/^[1-9]\d{0,17}$/) }).strict(), execute: async input => reais("analyzeOffer", await analyzeOfferTool(deps, ctx, input)) }),
    ...(opts?.marketActions === true ? {
      proposeSell: tool({ description: "Planeja uma oferta de venda para confirmação pela pessoa.", inputSchema: marketOfferSchema, execute: async input => proposeSellTool(deps, ctx, input) }),
      proposeBuy: tool({ description: "Planeja uma oferta de compra para confirmação pela pessoa.", inputSchema: marketOfferSchema, execute: async input => proposeBuyTool(deps, ctx, input) }),
      proposeCancel: tool({ description: "Planeja o cancelamento de uma oferta para confirmação pela pessoa.", inputSchema: z.object({ fundIndex, id: z.string().regex(/^[1-9]\d{0,17}$/) }).strict(), execute: async input => proposeCancelTool(deps, ctx, input) }),
      proposeAccept: tool({ description: "Planeja o aceite de uma oferta para confirmação pela pessoa.", inputSchema: z.object({ fundIndex, id: z.string().regex(/^[1-9]\d{0,17}$/) }).strict(), execute: async input => proposeAcceptTool(deps, ctx, input) }),
    } : {}),
  };
}
