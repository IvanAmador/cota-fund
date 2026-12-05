"use client";
import { useEffect } from "react";
import type { Address } from "viem";
import { Valor } from "@/components/Valor";
import { LinkExplorador, SeloEstado } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { explorerTx } from "@/lib/chain";
import { cotas } from "@/lib/format";
import { formatScaled } from "@/lib/format-price";
import type { FundOption } from "@/lib/funds";
import { useRead } from "@/lib/hooks/useRead";
import { readWalletHistory } from "@/lib/wallet-history-chain";

const LIMIT = 10;

/** Últimas transações da carteira, lidas dos eventos da rede (não só as desta sessão). */
export function HistoricoCarteira({ address, funds, version }: { address: Address; funds: readonly FundOption[]; version: number }) {
  const indices = funds.map((fund) => fund.index).join(",");
  const query = useRead(async () => ({ address, rows: await readWalletHistory(address, funds, LIMIT) }), [address, indices, version]);
  const rows = query.data?.address === address ? query.data.rows : undefined;
  const reload = query.reload;
  // O RPC pode demorar um bloco para indexar a transação recém-confirmada: relê uma vez depois.
  useEffect(() => {
    if (version === 0) return;
    const timer = window.setTimeout(() => void reload(), 5_000);
    return () => window.clearTimeout(timer);
  }, [version, reload]);
  return <section className="min-w-0 rounded-md border border-border bg-card p-4" aria-labelledby="historico-titulo">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold" id="historico-titulo">Transações recentes</h2>
      <Button variant="outline" type="button" disabled={query.loading} onClick={() => void reload()}>{query.loading ? "Atualizando…" : "Atualizar"}</Button>
    </div>
    <p className="text-sm text-muted-foreground">Últimas {LIMIT} operações desta carteira registradas na rede.</p>
    {Boolean(query.error) && <p className="mt-3 text-sm text-perda" role="alert">Não foi possível ler as transações da rede.</p>}
    {!rows ? !query.error && <p className="mt-3 text-sm">Lendo transações…</p>
      : rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nenhuma transação desta carteira ainda.</p>
      : <ol className="m-0 mt-3 list-none divide-y divide-border p-0">{rows.map((row) => <li key={row.hash} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeloEstado estado={row.tone}>{row.tone === "permitido" ? "Confirmada" : "Recusada"}</SeloEstado>
          <span className="min-w-0 break-words">{row.title}</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {row.qty !== undefined && <span className="font-mono tabular-nums">{cotas(row.qty)}</span>}
          {row.usd6 !== undefined && <span className="font-mono tabular-nums"><Valor inline tipo="transacao" usd6={row.usd6} tusd={`US$ ${formatScaled(row.usd6, 6, 2, 2)}`} /></span>}
          {row.timestamp > 0 && <span className="text-muted-foreground">{new Date(row.timestamp * 1000).toLocaleString("pt-BR")}</span>}
          <span className="font-mono"><LinkExplorador href={explorerTx(row.hash)}>{`${row.hash.slice(0, 8)}…${row.hash.slice(-6)}`}</LinkExplorador></span>
        </div>
      </li>)}</ol>}
  </section>;
}
