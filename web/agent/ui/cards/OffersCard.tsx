import { cambioView } from "./cambio-view";
import Link from "next/link";
import { cotas } from "@/lib/format";
import { fundLabel } from "@/lib/funds";
import type { ListOffersResult } from "@/agent/tools/read/market";
import { Badge } from "@/components/ui/badge";
import { formatUsd } from "@/lib/market-view";
import { emptyOffersMessage, offerPremiumLabel, offerRowTone, offersCount } from "./card-view";
import { Dinheiro } from "./money";

export function OffersCard({ data }: { data: Extract<ListOffersResult, { status: "ok" }> }) {
  const r = data.reference;
  const cambio = cambioView(data);
  const money = (value: string) => /^\d+$/.test(value) ? <Dinheiro usd={formatUsd(BigInt(value))} brl={cambio?.valor(value)} /> : "Não disponível";
  const usd = (value: string) => /^\d+$/.test(value) ? formatUsd(BigInt(value)) : "Não disponível";
  return <section className="min-w-0 space-y-4 rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4 text-[var(--ink)]">
    <header className="space-y-1"><h3 className="font-semibold">Ofertas do fundo {fundLabel(data.fundIndex)}</h3><p className="text-sm text-[var(--ink-muted)]">{offersCount(data.total)}{data.truncated && " Exibindo até 10."}</p></header>
    {r.paused && <Badge variant="bloqueado">Mercado pausado</Badge>}
    {data.offers.length === 0 && <p className="text-sm">{emptyOffersMessage(data.limitNote)}</p>}
    <ul className="space-y-3 text-sm">{data.offers.map(offer => <li key={offer.id} className="min-w-0 space-y-2 rounded-sm border border-[var(--border-subtle)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">Oferta #{offer.id} · {offer.side === "venda" ? "Venda" : "Compra"} de {cotas(offer.qty)}</p>{offer.makerIsYou && <Badge variant="neutro">Sua oferta</Badge>}{offerRowTone(offer) === "bloqueado" && <Badge variant="bloqueado">{offer.inBand ? "Com recusa" : "Fora da faixa"}</Badge>}</div>
      <dl className="grid grid-cols-2 gap-2"><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Preço por cota</dt><dd>{money(offer.priceUsd6)}</dd></div><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Em relação ao NAV</dt><dd>{offerPremiumLabel(offer.premiumBps)}</dd></div></dl>
      <p className="text-xs text-[var(--ink-muted)]">Expira em {new Date(offer.expiresAt * 1000).toLocaleString("pt-BR")}</p>
    </li>)}</ul>
    {data.offers.length > 0 && data.limitNote && <p className="text-xs text-[var(--ink-muted)]">{data.limitNote}</p>}
    <dl className="grid grid-cols-2 gap-3 text-sm"><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">NAV por cota</dt><dd><div>{money(r.navUsd6)}</div><Badge className="mt-1" variant={r.navFresh ? "permitido" : "desatualizado"}>{r.navFresh ? "Atualizado" : "Desatualizado"}</Badge></dd></div><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Preço permitido (±{r.bandBps / 100}%)</dt><dd><span className="whitespace-nowrap">{usd(r.bandMinUsd6)}</span> a <span className="whitespace-nowrap">{usd(r.bandMaxUsd6)}</span></dd></div><div><dt className="text-xs text-[var(--ink-muted)]">Spread (comprador)</dt><dd>{r.spreadBps / 100}%</dd></div><div><dt className="text-xs text-[var(--ink-muted)]">Penalidade (vendedor)</dt><dd>{r.penaltyBps / 100}%</dd></div></dl>
    <Link className="inline-flex min-h-11 items-center rounded border border-[var(--border-subtle)] px-3 text-sm" href="/mercado">Abrir mercado</Link>
    <p className="text-xs text-[var(--ink-muted)]">{data.scanned} ordens consultadas em {new Date(data.asOf).toLocaleString("pt-BR")}.{cambio && ` ${cambio.label}`}</p>
  </section>;
}
