"use client";

import Link from "next/link";
import { IconeCesta } from "@/components/Icone";
import { Valor } from "@/components/Valor";
import { EstadoMercado, hora, useMercadoHome } from "@/components/home/MercadoHome";
import { navSourceLabel } from "@/lib/nav-evidence";

export function FaixaFundos() {
  const { estado } = useMercadoHome();
  return <section className="space-y-6 border-t border-border py-12" aria-labelledby="fundos-titulo">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">Fundos</p><h2 id="fundos-titulo" className="text-2xl font-semibold tracking-tight">Fundos disponíveis</h2></div><EstadoMercado /></div>
    {estado.dados && (estado.dados.fundos.length === 0 ? <p className="text-muted-foreground">Nenhum fundo encontrado.</p> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{estado.dados.fundos.map(fundo => <article key={fundo.index} className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-5 sm:p-6">
      <div className="flex items-start gap-3"><IconeCesta chaves={fundo.cesta?.map(ativo => ativo.icon) ?? []} tamanho={32} /><div className="min-w-0"><h3 className="break-words text-lg font-semibold">{fundo.name}</h3><p className="text-sm text-muted-foreground" translate="no">{fundo.symbol}</p></div></div>
      <div className="my-5 grow border-y border-border py-4"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Composição</p><p className="text-sm leading-relaxed">{fundo.cesta === null ? "Composição indisponível" : fundo.cesta.length ? fundo.cesta.map(ativo => `${ativo.nome} ${(ativo.pesoBps / 100).toLocaleString("pt-BR")}%`).join(" · ") : "Nenhum ativo encontrado."}</p></div>
      <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">NAV por cota</p>{fundo.nav.estado === "ok" ? <><div className="mt-1 text-xl font-semibold tabular-nums"><Valor tipo="consulta" usd6={fundo.nav.usd6} /></div><p className="mt-1 text-xs text-muted-foreground">{navSourceLabel(fundo.nav.fonte)} · {hora(fundo.nav.ts * 1000)}</p></> : <p className="mt-1 text-sm text-muted-foreground">NAV indisponível</p>}</div>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-primary"><Link className="inline-flex min-h-11 items-center hover:underline" href="/subscrever">Subscrever →</Link><Link className="inline-flex min-h-11 items-center hover:underline" href="/mercado">Ver ofertas →</Link></div>
    </article>)}</div>)}
  </section>;
}
