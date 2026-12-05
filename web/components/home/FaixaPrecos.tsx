"use client";

import { Icone } from "@/components/Icone";
import { EstadoMercado, hora, useMercadoHome } from "@/components/home/MercadoHome";
import { useCambio } from "@/lib/cambio/context";
import { formatTaxa } from "@/lib/cambio/convert";
import { chain } from "@/lib/chain";
import { shortAddress } from "@/lib/evidence";

const dataHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function FaixaCambio() {
  const { cotacao, taxaE6 } = useCambio();
  const disponivel = cotacao.estado !== "indisponivel" && taxaE6 !== null;
  return <aside aria-label="Câmbio para exibir em R$" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-accent p-5">
    <div className="flex min-w-0 items-center gap-4"><div className="flex shrink-0 items-center gap-2"><Icone chave="awesomeapi" tamanho={28} /><Icone chave="brl" tamanho={28} /></div><div className="min-w-0">
      <p className="text-xl font-semibold tabular-nums">{disponivel ? `US$ 1 = ${formatTaxa(taxaE6)}` : "Câmbio indisponível"}</p>
      {disponivel && <p className="text-xs text-muted-foreground">AwesomeAPI · compra · {dataHora.format(new Date(cotacao.fonteTs * 1000))}{cotacao.estado === "desatualizado" && " (desatualizado)"}</p>}
    </div></div>
    <p className="text-sm text-muted-foreground">Não altera o NAV nem os contratos.</p>
  </aside>;
}

export function FaixaPrecos() {
  const { estado } = useMercadoHome();
  return <section className="space-y-6 border-t border-border py-12" aria-labelledby="precos-titulo">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">Dados de mercado</p><h2 id="precos-titulo" className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Icone chave={chain.id === 31337 ? "placeholder" : "chainlink"} tamanho={28} />{chain.id === 31337 ? "Feeds simulados" : "Preços Chainlink"}</h2></div><EstadoMercado /></div>
    {estado.dados && (estado.dados.precos.length ? <ul className="grid min-w-0 grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">{estado.dados.precos.map(item => <li key={item.feed} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4"><div className="flex min-w-0 items-center gap-2"><Icone chave={item.icon} tamanho={28} /><div className="min-w-0"><p className="break-words font-semibold">{item.nome.includes("/") ? item.nome : `${item.nome} / USD`}</p>{item.icon === "placeholder" && <p className="font-mono text-xs text-muted-foreground">{shortAddress(item.feed)}</p>}</div></div><div className="mt-auto tabular-nums">{item.preco.estado === "indisponivel" ? <p className="text-sm text-muted-foreground">Indisponível</p> : <><p className="text-lg font-semibold">US$ {item.preco.valor}</p><p className="text-xs text-muted-foreground">{hora(item.preco.ts * 1000)}{item.preco.estado === "nao-confiavel" && " · não confiável"}</p></>}{item.invalidoEm.length > 0 && <p className="break-words text-xs text-muted-foreground">Não aceito por: {item.invalidoEm.join(", ")}</p>}</div></li>)}</ul> : <p className="text-sm text-muted-foreground">Nenhum preço encontrado.</p>)}
    <p className="text-xs text-muted-foreground">Preços da cesta primária de cada fundo.</p>
    <FaixaCambio />
  </section>;
}
