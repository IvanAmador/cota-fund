"use client";

import { ExternalLink, Sparkles } from "lucide-react";
import { useAgentContext } from "@/agent/ui/AgentProvider";
import { Icone, IconeCesta } from "@/components/Icone";
import { useMercadoHome } from "@/components/home/MercadoHome";
import { Button } from "@/components/ui/button";
import { chain, explorerAddress } from "@/lib/chain";
import { shortAddress } from "@/lib/evidence";
import { explainQuestion, HOME_CONTRACTS } from "@/lib/home-contracts";

export function Contratos() {
  const { available, ask } = useAgentContext();
  const { estado } = useMercadoHome();
  return <section className="mt-6 flex flex-col gap-5 border-t border-[var(--border-subtle)] pt-8">
    <div>
      <h2 className="text-balance text-2xl font-semibold">Contratos {chain.id === 31337 ? "no Anvil" : "na Base Sepolia"}</h2>
      {chain.id === 84532 && <p className="mt-2 text-muted-foreground">Chain ID 84532, com código verificado no Basescan.</p>}
    </div>
    <ul className="rounded-lg border border-[var(--border-subtle)] bg-card">
      {HOME_CONTRACTS.map(contract => {
        const href = explorerAddress(contract.address);
        const fundo = estado.dados?.fundos.find(item => contract.name === `Fundo ${item.symbol}`);
        return <li key={contract.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--border-subtle)] px-4 py-3 last:border-b-0">
          <b className="inline-flex basis-[200px] items-center gap-2" translate="no">{contract.name === "tUSD" && <Icone chave="tusd" />}{contract.name.startsWith("Fundo ") && <IconeCesta chaves={fundo?.cesta?.map(ativo => ativo.icon) ?? []} tamanho={20} />}{contract.name}</b>
          <span className="min-w-0 flex-[1_1_280px] break-words text-sm text-muted-foreground">{contract.role}</span>
          {href ? <a className="inline-flex min-h-11 items-center gap-1 font-mono text-sm underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2" href={`${href}#code`} target="_blank" rel="noreferrer" translate="no">{shortAddress(contract.address)}<ExternalLink aria-hidden="true" size={16} /></a> : <span className="inline-flex min-h-11 items-center font-mono text-sm" translate="no">{shortAddress(contract.address)}</span>}
          {available && <Button type="button" variant="outline" className="min-h-11" aria-label={`Pedir ao assistente para explicar: ${contract.name}`} onClick={() => ask(explainQuestion(contract.name))}><Sparkles aria-hidden="true" /> Explicar</Button>}
        </li>;
      })}
    </ul>
  </section>;
}
