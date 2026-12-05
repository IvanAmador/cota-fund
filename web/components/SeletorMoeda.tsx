"use client";
import { useCambio } from "@/lib/cambio/context";
import { OrigemCambio } from "@/components/Valor";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useId } from "react";
export function SeletorMoeda() {
  const { moeda, setMoeda } = useCambio();
  const avisoId = useId();
  const aviso = "Equivalente simulado. tUSD é moeda de teste, sem valor; considera 1 tUSD = 1 USD.";
  return <><span id={avisoId} className="sr-only">{aviso}</span><Tooltip delayDuration={700}><TooltipTrigger asChild onFocus={(e) => { if (!(e.target as HTMLElement).matches(":focus-visible")) e.preventDefault(); }}><div role="group" aria-label="Moeda" aria-describedby={avisoId} className="inline-flex shrink-0 rounded border border-[var(--border)] text-xs">{(["tUSD", "BRL"] as const).map((m) => <button key={m} type="button" aria-describedby={avisoId} aria-pressed={moeda === m} onClick={() => setMoeda(m)} className="min-h-11 min-w-11 rounded px-2 aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">{m === "BRL" ? "R$" : "US$"}</button>)}</div></TooltipTrigger><TooltipContent side="bottom" className="max-w-[min(20rem,90vw)]"><div>{aviso}</div><div><OrigemCambio /></div></TooltipContent></Tooltip></>;
}
