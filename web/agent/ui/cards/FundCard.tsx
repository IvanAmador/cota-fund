import { cambioView } from "./cambio-view";
import { formatUsd } from "@/lib/market-view";
import { Badge } from "@/components/ui/badge";
import { DinheiroTexto } from "./money";

export function fundRows(data: Record<string, unknown>): [string, string][] {
  const nav = data.nav && typeof data.nav === "object" ? data.nav as Record<string, unknown> : {};
  const missing = "Não disponível";
  const text = (value: unknown) => typeof value === "string" && value ? value : missing;
  const number = (value: unknown) => typeof value === "string" && /^\d+$/.test(value) ? BigInt(value).toLocaleString("pt-BR") : missing;
  const usd = (value: unknown) => typeof value === "string" && /^\d+$/.test(value) ? `${formatUsd(BigInt(value))}` : missing;
  const cambio = cambioView(data);
  // Resíduo abaixo de meio centavo aparece como US$ 0,00: mostrar "R$ 0,01" ao lado confunde.
  const dust = (v: unknown) => typeof v === "string" && /^\d+$/.test(v) && BigInt(v) < 5000n;
  const valor = (v: unknown) => `${usd(v)}${!dust(v) && cambio?.valor(v) ? ` · ${cambio.valor(v)}` : ""}`;
  return [["Nome", text(data.name)], ["Símbolo", text(data.symbol)], ["Cotas emitidas", number(data.totalSupply)], ["Cotas autorizadas", number(data.authorizedShares)], ["NAV", valor(nav.usd6)], ["Fonte do NAV", text(data.navSource)], ["NAV atualizado", typeof nav.fresh === "boolean" ? (nav.fresh ? "Sim" : "Não") : missing], ["Patrimônio líquido", usd(data.plUsd6)], ["Caixa", valor(data.cashUsd6)]];
}
export function FundCard({ data }: { data: unknown }) {
  if (!data || typeof data !== "object") return null;
  const rows = fundRows(data as Record<string, unknown>);
  const name = rows.find(([label]) => label === "Nome")?.[1];
  const symbol = rows.find(([label]) => label === "Símbolo")?.[1];
  const cambio = cambioView(data);
  return <section className="min-w-0 space-y-4 break-words rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4">
    <header className="flex min-w-0 flex-wrap items-center gap-2"><h3 className="min-w-0 break-all font-semibold">{name}</h3><Badge className="max-w-full whitespace-normal break-all" variant="neutro">{symbol}</Badge></header>
    <dl className="grid grid-cols-2 gap-4">{rows.filter(([label]) => label !== "Nome" && label !== "Símbolo").map(([label, value]) => <div key={label} className="min-w-0 space-y-1"><dt className="text-xs text-[var(--ink-muted)]">{label === "NAV" ? "NAV por cota" : label}</dt><dd className="break-words font-mono text-sm tabular-nums">{label === "Fonte do NAV" ? <Badge variant={value === "Chainlink" ? "permitido" : value === "Fallback assinado" ? "pendente" : "bloqueado"}>{value}</Badge> : label === "NAV atualizado" ? <Badge variant={value === "Sim" ? "permitido" : value === "Não" ? "desatualizado" : "neutro"}>{value}</Badge> : <DinheiroTexto value={value} />}</dd></div>)}</dl>
    {cambio && <p className="text-xs text-[var(--ink-muted)]">{cambio.label}</p>}
  </section>;
}
