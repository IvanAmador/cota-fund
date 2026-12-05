import { cotas } from "@/lib/format";
import { Dinheiro } from "./money";
import { portfolioView } from "./portfolio-view";

export function PortfolioCard({ data }: { data: unknown }) {
  const view = portfolioView(data);
  if (!view) return null;
  return <section className="min-w-0 space-y-3 rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4">
    <h3 className="font-semibold">Sua carteira</h3>
    {view.totalWealth && <div><p className="text-xs text-[var(--ink-muted)]">Patrimônio total estimado</p><Dinheiro className="font-mono text-xl font-semibold tabular-nums" usd={view.totalWealth} brl={view.totalWealthBrl} /></div>}
    <dl className="grid grid-cols-2 gap-3 text-sm"><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Saldo tUSD</dt><dd className="font-mono tabular-nums"><Dinheiro usd={view.balance} brl={view.balanceBrl} /></dd></div><div className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">Total estimado em fundos</dt><dd className="font-mono tabular-nums">{view.fundsTotal ? <Dinheiro usd={view.fundsTotal} brl={view.fundsTotalBrl} /> : "Não disponível"}</dd></div></dl>
    <ul className="min-w-0 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-sm">{view.funds.map((fund, index) => <li key={index} className="min-w-0 py-2">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 break-words"><strong>{fund.symbol}</strong> <span className="font-mono tabular-nums">· {cotas(fund.balance)}</span><span className="block text-xs text-[var(--ink-muted)]">{fund.name}</span></div>
        <div className="text-right font-mono tabular-nums"><Dinheiro usd={fund.value} brl={fund.valueBrl} /></div>
      </div>
      {fund.hasLocked && <p className="mt-1 break-words text-xs text-[var(--ink-muted)]"><span className="font-mono tabular-nums">{fund.released}</span> liberadas · <span className="font-mono tabular-nums">{fund.locked}</span> bloqueadas{fund.release && ` · ${fund.release}`}</p>}
    </li>)}</ul>
    {view.emptyFunds.length > 0 && <p className="break-words text-xs text-[var(--ink-muted)]">Sem posição: {view.emptyFunds.map(fund => fund.symbol).join(", ")}</p>}
    {view.cambio && <p className="text-xs text-[var(--ink-muted)]">{view.cambio}</p>}
  </section>;
}
