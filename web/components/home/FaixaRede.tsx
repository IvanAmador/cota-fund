"use client";

import { Icone } from "@/components/Icone";
import { Contratos } from "@/components/home/Contratos";
import { useMercadoHome } from "@/components/home/MercadoHome";
import { chain } from "@/lib/chain";
import { REDE_BASE_SEPOLIA } from "@/lib/icons";

export function FaixaRede() {
  const { estado } = useMercadoHome();
  const local = chain.id === 31337;
  return <section className="border-t border-border py-12" aria-labelledby="rede-titulo"><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">Rede</p><div className="flex items-center gap-3"><Icone chave={local ? "placeholder" : "base"} tamanho={32} /><h2 id="rede-titulo" className="text-2xl font-semibold tracking-tight">{local ? "Anvil local" : REDE_BASE_SEPOLIA.nome}</h2></div>
    <div className="mt-5 flex flex-wrap gap-x-8 gap-y-3 text-sm text-muted-foreground"><span>Chain ID <b className="text-foreground">{chain.id}</b></span>{!local && <><span>Moeda <b className="text-foreground">{REDE_BASE_SEPOLIA.moeda}</b></span><span>Bloco <b className="text-foreground">{estado.dados?.bloco != null ? estado.dados.bloco.toLocaleString("pt-BR") : "indisponível"}</b></span></>}</div>
    {!local && <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-primary">{[["Base", REDE_BASE_SEPOLIA.site], ["Basescan", REDE_BASE_SEPOLIA.basescan], ["Blockscout", REDE_BASE_SEPOLIA.blockscout]].map(([nome, href]) => <a key={href} href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center hover:underline">{nome} ↗</a>)}</div>}
    <Contratos />
  </section>;
}
