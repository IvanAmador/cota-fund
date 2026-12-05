import { cambioView } from "./cambio-view";
import Link from "next/link";
import type { AnalyzeOfferResult } from "@/agent/tools/read/market";
import { Badge } from "@/components/ui/badge";
import { cotas } from "@/lib/format";
import { fundLabel } from "@/lib/funds";
import { calculationRows, formatUsd } from "@/lib/market-view";
import { analysisHeadline, analysisSummary, analysisVerdict, offerPremiumLabel, quoteFromSerialized } from "./card-view";
import { Dinheiro } from "./money";

const checkLabels: Record<string, string> = { MAKER: "Outra pessoa criou a oferta", OFFER_NOT_OPEN: "Oferta aberta", OFFER_EXPIRED: "Oferta no prazo", PAUSED: "Mercado ativo", ORACLE_STALE: "NAV atualizado", PRICE_OUT_OF_BAND: "Preço na faixa", INSUFFICIENT_SHARES: "Saldo de cotas", COMPLIANCE: "Regras de transferência", SHARES_ALLOWANCE: "Autorização de cotas", INSUFFICIENT_FUNDS: "Saldo de tUSD", FUNDS_ALLOWANCE: "Autorização de tUSD" };
type Check = Extract<AnalyzeOfferResult, { status: "ok" }>["checks"][number];

function CheckList({ checks }: { checks: Check[] }) {
  return <ul className="space-y-2">{checks.map(check => <li key={check.key} className="flex flex-wrap items-start gap-2 text-sm"><Badge variant={check.state === "ok" ? "permitido" : check.state === "falhou" ? "bloqueado" : "pendente"}>{check.state === "ok" ? "Ok" : check.state === "falhou" ? "Falta" : "Não avaliado"}</Badge><span className="min-w-0 flex-1 break-words">{checkLabels[check.key] ?? check.key}{check.state === "falhou" && `: ${check.message}`}</span></li>)}</ul>;
}

export function OfferAnalysisCard({ data }: { data: Extract<AnalyzeOfferResult, { status: "ok" }> }) {
  const cambio = cambioView(data);
  const verdict = analysisVerdict(data);
  const quote = data.quote ? quoteFromSerialized(data.quote) : null;
  const headline = quote ? analysisHeadline(data.yourRole, quote) : null;
  const brl = (value: bigint | string) => cambio?.valor(String(value));
  const price = /^\d+$/.test(data.offer.priceUsd6) ? BigInt(data.offer.priceUsd6) : null;
  const pending = data.checks.filter(check => check.state !== "ok" && !(data.takerApproval && check.state === "falhou"));
  return <section className="min-w-0 space-y-4 break-words rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4 text-[var(--ink)]">
    <header className="space-y-2"><h3 className="font-semibold">Análise da oferta {data.offer.id}</h3><p className="text-sm text-[var(--ink-muted)]">Oferta de {data.offer.side} · {cotas(data.offer.qty)} de <span translate="no">{fundLabel(data.offer.fundIndex)}</span></p><Badge variant={verdict.tone}>{verdict.label}</Badge>{verdict.detail && <p className="text-sm">{verdict.detail}</p>}</header>
    {headline && <div className="rounded-sm border border-[var(--border-subtle)] p-3"><p className="text-xs text-[var(--ink-muted)]">{headline.label}</p><Dinheiro className="font-mono text-xl font-semibold tabular-nums" usd={formatUsd(headline.value)} brl={brl(headline.value)} /></div>}
    <dl className="grid grid-cols-2 gap-3 text-sm"><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Preço por cota</dt><dd>{price !== null ? <Dinheiro usd={formatUsd(price)} brl={brl(price)} /> : "Não disponível"}</dd></div><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Em relação ao NAV</dt><dd>{offerPremiumLabel(data.offer.premiumBps)}</dd></div></dl>
    {data.quote && !quote && <p>Não foi possível verificar a cotação.</p>}
    {data.checks.length > 0 && <div className="space-y-2"><p className="text-sm font-semibold">{analysisSummary(data.checks)}</p>{pending.length > 0 && <CheckList checks={pending} />}</div>}
    {(quote || data.checks.length > 0) && <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center underline">Ver cálculo e todas as verificações</summary><div className="space-y-4 pt-2">
      {quote && <dl className="space-y-2">{calculationRows(quote).map(row => <div key={row.label} className="flex items-start justify-between gap-3"><dt className="min-w-0">{row.label}<span className="block text-xs text-[var(--ink-muted)]">{row.note}</span></dt><dd className="text-right font-mono tabular-nums"><Dinheiro usd={formatUsd(row.value)} brl={brl(row.value)} /></dd></div>)}</dl>}
      {data.checks.length > 0 && <CheckList checks={data.checks} />}
    </div></details>}
    {data.nextSteps.map((step, i) => <p className="text-sm text-[var(--ink-muted)]" key={i}>{step}</p>)}
    <Link className="inline-flex min-h-11 items-center rounded border border-[var(--border-subtle)] px-3 text-sm" href="/mercado">Abrir mercado</Link>
    <p className="text-xs text-[var(--ink-muted)]">Estimativa em {new Date(data.asOf).toLocaleString("pt-BR")}.{cambio && ` ${cambio.label}`}</p>
  </section>;
}
