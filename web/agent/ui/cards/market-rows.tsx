import type { MarketIntent, MarketSummary } from "@/agent/guards/intent";
import { chain } from "@/lib/chain";
import { explorerAddressLink, MARKET } from "@/lib/contracts/clients";
import { cotas } from "@/lib/format";
import { formatUsd } from "@/lib/market-view";
import { abbreviateAddress, offerPremiumLabel } from "./card-view";
import type { MarketViewRow } from "./MarketProposalView";

export function marketRows(summary: MarketSummary, op: MarketIntent["op"], account: { name: string; address: string }, role?: string): MarketViewRow[] {
  const href = explorerAddressLink(MARKET);
  return [
    { term: "Fundo", value: <span translate="no">{summary.symbol}</span> },
    ...(summary.side ? [{ term: "Tipo", value: summary.side === "venda" ? "Oferta de venda" : "Oferta de compra" }] : []),
    ...(summary.quantity ? [{ term: "Quantidade", value: cotas(summary.quantity) }] : []),
    ...(summary.priceUsd6 && /^\d+$/.test(summary.priceUsd6) ? [{ term: "Preço por cota", value: `${formatUsd(BigInt(summary.priceUsd6))}` }] : []),
    ...(summary.navUsd6 !== "0" && summary.premiumBps !== undefined ? [{ term: "Em relação ao NAV", value: offerPremiumLabel(summary.premiumBps) }] : []),
    ...(summary.validity ? [{ term: "Validade da oferta", value: summary.validity }] : []),
    ...(op === "accept" ? [{ term: "Seu papel", value: role ?? "Consultando…" }] : []),
    { term: "Conta ativa", secondary: true, value: <>{account.name} <span className="font-mono" title={account.address} translate="no">{abbreviateAddress(account.address)}</span></> },
    { term: "Rede", secondary: true, value: chain.name },
    { term: "Contrato do mercado", secondary: true, value: <span className="font-mono" translate="no">{href ? <a href={href} target="_blank" rel="noreferrer" className="underline" title={MARKET}>{abbreviateAddress(MARKET)} ↗</a> : MARKET}</span>, wide: true },
  ];
}
