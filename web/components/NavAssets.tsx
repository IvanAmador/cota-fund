import { Valor } from "@/components/Valor";
import { Icone } from "@/components/Icone";
import { explorerAddress } from "@/lib/chain";
import { formatScaled } from "@/lib/format-price";
import type { NavAssetRow } from "@/lib/nav-evidence";

function FeedLink({ row }: { row: NavAssetRow }) {
  const href = explorerAddress(row.feed);
  const short = `${row.feed.slice(0, 6)}…${row.feed.slice(-4)}`;
  return href ? <a href={href} target="_blank" rel="noreferrer" aria-label={`Endereço do feed ${row.name} no explorador`} title={row.feed}>{short}</a> : <span title={row.feed}>{short}</span>;
}

export function NavAssets({ rows, cambio = false }: { rows: NavAssetRow[]; cambio?: boolean }) {
  return <>
    <div className="hidden min-w-0 overflow-x-auto md:block">
      <table className="w-full text-sm [&_th]:px-2 [&_th]:text-left [&_td]:px-2 [&_td]:py-2">
        <caption className="sr-only">Memória de cálculo do NAV</caption>
        <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço unitário</th><th>Peso alvo</th><th>Peso atual</th><th>Valor</th><th>Atualizado</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={`${row.feed}-${index}`}>
          <td><Icone chave={row.icon} /> {row.name}<br /><FeedLink row={row} /></td><td>{row.quantity}</td><td>{row.unitPrice}</td><td>{row.targetPct}</td><td>{row.currentPct}</td><td>{cambio ? <Valor tipo="consulta" usd6={row.valueUsd6} tusd={`US$ ${formatScaled(row.valueUsd6, 6, 2, 2)}`} /> : `US$ ${formatScaled(row.valueUsd6, 6, 2, 2)}`}</td><td>{new Date(Number(row.updatedAt) * 1000).toLocaleString("pt-BR")}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="grid min-w-0 gap-3 md:hidden" aria-label="Memória de cálculo do NAV">
      {rows.map((row, index) => <article key={`${row.feed}-${index}`} className="min-w-0 rounded-md border p-3 text-sm">
        <h4 className="font-semibold"><Icone chave={row.icon} /> {row.name}</h4><FeedLink row={row} />
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
          <dt>Quantidade</dt><dd>{row.quantity}</dd><dt>Preço unitário</dt><dd>{row.unitPrice}</dd><dt>Peso alvo</dt><dd>{row.targetPct}</dd><dt>Peso atual</dt><dd>{row.currentPct}</dd><dt>Valor</dt><dd>{cambio ? <Valor tipo="consulta" usd6={row.valueUsd6} tusd={`US$ ${formatScaled(row.valueUsd6, 6, 2, 2)}`} /> : `US$ ${formatScaled(row.valueUsd6, 6, 2, 2)}`}</dd><dt>Atualizado</dt><dd>{new Date(Number(row.updatedAt) * 1000).toLocaleString("pt-BR")}</dd>
        </dl>
      </article>)}
    </div>
  </>;
}
