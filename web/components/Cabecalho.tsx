"use client";
import { Valor } from "@/components/Valor";

import Link from "next/link";
import { SeletorMoeda } from "@/components/SeletorMoeda";
import { usePathname } from "next/navigation";
import { SeletorPersona } from "@/components/SeletorPersona";
import { Icone } from "@/components/Icone";
import { chain } from "@/lib/chain";
import { Menu } from "lucide-react";
import { getPersona, personaAddress } from "@/lib/personas";
import { useSession } from "@/lib/session";
import { useFundCatalog } from "@/lib/fund-catalog";
import { FUNDS } from "@/lib/funds";
import { formatTusd, formatUsd } from "@/lib/format";
import { usePatrimonio } from "@/lib/hooks/usePatrimonio";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const nav = [["/carteira", "Carteira"], ["/transferir", "Transferir"], ["/mercado", "Mercado"], ["/evidencias", "Evidências"], ["/subscrever", "Subscrever"], ["/emissor", "Emissor"], ["/burlar", "Tente burlar"]] as const;
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";
export function Cabecalho() {
  const path = usePathname();
  const session = useSession();
  const persona = getPersona(session.persona) ?? getPersona("A")!;
  const catalog = useFundCatalog();
  const patrimonio = usePatrimonio(personaAddress(persona.id), catalog.data ?? FUNDS);
  const navLink = (url: string) => `flex min-h-11 items-center border-b-2 px-2 text-sm whitespace-nowrap ${path === url ? "border-[var(--primary)] text-[var(--ink)]" : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]"} ${focus}`;
  return <>
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-[var(--border-subtle)] bg-[var(--surface-raised)] px-4 py-2 text-xs text-[var(--ink-muted)] md:px-6"><span>Dados fictícios · Rede de teste {Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337) === 31337 ? "Anvil local" : "Base Sepolia"}, sem valor real</span><span>Hacklab Glina 2026 · desafio D-9</span></div>
    <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2 md:px-6">
      <Link href="/" className={`flex min-h-11 shrink-0 items-center gap-2 text-lg font-semibold text-[var(--ink)] ${focus}`}><Icone chave="cotafund" tamanho={28} />CotaFund</Link>
      <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--ink-muted)] lg:inline-flex"><Icone chave={chain.id === 84532 ? "base" : "placeholder"} tamanho={14} />{chain.id === 84532 ? "Base Sepolia" : "Anvil local"}</span>
      <nav aria-label="Principal" className="order-last hidden w-full flex-wrap md:flex xl:order-none xl:w-auto xl:flex-1">{nav.map(([url, label]) => <Link key={url} href={url} className={navLink(url)} aria-current={path === url ? "page" : undefined}>{label}</Link>)}</nav>
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 sm:gap-2">
        <Tooltip><TooltipTrigger asChild><button type="button" className={`flex min-h-11 w-36 shrink-0 flex-col justify-center rounded border border-[var(--border)] px-2 text-left ${focus}`}><span className="text-[11px] text-[var(--ink-muted)]">Patrimônio{patrimonio.status === "ready" && patrimonio.partial ? " · parcial" : ""}</span><span className="truncate font-mono text-xs tabular-nums text-[var(--ink)]">{patrimonio.status === "ready" ? patrimonio.totalUsd6 === null ? "Indisponível" : <Valor tipo="consulta" semApoio usd6={patrimonio.totalUsd6} tusd={formatUsd(patrimonio.totalUsd6)} /> : "—"}</span></button></TooltipTrigger><TooltipContent side="bottom" className="max-w-[min(20rem,90vw)]"><div>tUSD: {patrimonio.tusdUsd6 === null ? "Indisponível" : <Valor semApoio tipo="consulta" usd6={patrimonio.tusdUsd6} tusd={formatTusd(patrimonio.tusdUsd6)} />}</div><div>Cotas ao NAV:</div>{patrimonio.porFundo.map((fund) => <div key={fund.index}>{fund.symbol}: {fund.valueUsd6 === null ? "Indisponível" : <Valor semApoio tipo="consulta" usd6={fund.valueUsd6} tusd={formatUsd(fund.valueUsd6)} />}</div>)}</TooltipContent></Tooltip>
        <SeletorMoeda />
        <SeletorPersona />
        <Sheet><SheetTrigger asChild><button type="button" aria-label="Abrir menu" className={`flex size-11 shrink-0 items-center justify-center rounded border border-[var(--border)] md:hidden ${focus}`}><Menu size={20} /></button></SheetTrigger><SheetContent><SheetHeader><SheetTitle>Menu</SheetTitle></SheetHeader><nav aria-label="Principal" className="flex flex-col px-4">{nav.map(([url, label]) => <SheetClose asChild key={url}><Link href={url} className={navLink(url)} aria-current={path === url ? "page" : undefined}>{label}</Link></SheetClose>)}</nav></SheetContent></Sheet>
      </div>
    </header>
  </>;
}
