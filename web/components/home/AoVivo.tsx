"use client";

import Link from "next/link";
import { ArrowRight, Check, CircleX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { chain, explorerTx } from "@/lib/chain";
import { relativeAge, shortAddress } from "@/lib/evidence";
import { openFeed } from "@/lib/live-feed-chain";
import { searchFeed, type FeedResult, type FeedRow } from "@/lib/live-feed";

const initial: FeedResult = { rows: [], refusal: null, done: false, failed: false };
function Row({ row, highlighted = false }: { row: FeedRow; highlighted?: boolean }) {
  const link = explorerTx(row.hash);
  const age = row.timestamp === null ? `bloco ${row.blockNumber}` : relativeAge(row.timestamp);
  return <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2 px-5 py-3">
    <Badge variant={highlighted ? "neutro" : row.tone} className="w-[108px] justify-start">{highlighted ? <CircleX aria-hidden="true" className="text-estado-bloqueado" /> : row.tone === "permitido" ? <Check aria-hidden="true" /> : row.tone === "bloqueado" ? <CircleX aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}{highlighted ? "Recusa" : row.kind}</Badge>
    <div className="min-w-0 flex-[1_1_220px] break-words">{row.text}<div className="text-xs text-muted-foreground tabular-nums">{highlighted ? `Última recusa, ${age}` : age} · {link ? <a className="inline-flex min-h-11 items-center font-mono hover:underline" href={link} target="_blank" rel="noreferrer" translate="no">{shortAddress(row.hash)}</a> : <span className="font-mono" translate="no">{shortAddress(row.hash)}</span>}</div></div>
  </div>;
}
export function AoVivo() {
  const [result, setResult] = useState<FeedResult>(initial);
  const [partial, setPartial] = useState(false);
  const sequence = useRef(0);
  const start = () => {
    const id = ++sequence.current; const cancelled = () => sequence.current !== id;
    setResult(previous => ({ ...previous, done: false, failed: false }));
    void (async () => {
      try {
        const feed = await openFeed(); if (cancelled()) return;
        setPartial(feed.partial);
        await searchFeed({ ...feed, cancelled, onUpdate: next => setResult(previous => {
          if (next.rows.length || (next.done && !next.failed)) return next;
          return { ...next, rows: previous.rows, refusal: previous.refusal };
        }) });
      } catch {
        if (!cancelled()) setResult(previous => ({ ...previous, done: true, failed: true }));
      }
    })();
  };
  useEffect(() => { start(); return () => { sequence.current++; }; }, []);
  const loading = !result.done && result.rows.length === 0;
  return <section aria-live="polite" aria-busy={!result.done} aria-label={chain.id === 31337 ? "Ao vivo no Anvil" : "Ao vivo na Base Sepolia"} className="min-w-0 overflow-hidden rounded-xl border border-border bg-card text-sm text-card-foreground">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4"><h2 className="text-balance text-[17px] font-semibold">{chain.id === 31337 ? "Ao vivo no Anvil" : "Ao vivo na Base Sepolia"}</h2><Button type="button" variant="outline" className="min-h-11" disabled={!result.done} onClick={start}>{result.done ? "Atualizar" : "Atualizando…"}</Button></div>
    {result.failed && result.rows.length > 0 && <p className="bg-estado-desatualizado-bg px-5 py-3 text-estado-desatualizado">A última atualização falhou. Estas linhas podem estar desatualizadas.</p>}
    {partial && <p className="px-5 py-3 text-muted-foreground">Lista parcial: não foi possível ler os fundos criados na demo.</p>}
    {loading && <div className="space-y-3 p-5"><p className="text-muted-foreground">Consultando a rede…</p>{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-11" />)}</div>}
    {result.done && result.failed && !result.rows.length && <div role="alert" className="flex flex-col items-start gap-3 px-5 py-8"><b>Não foi possível consultar a rede.</b><p className="text-muted-foreground">O roteiro continua disponível. Tente de novo ou abra as Evidências.</p><Button type="button" variant="outline" className="min-h-11" onClick={start}>Tentar de novo</Button></div>}
    {result.done && !result.failed && !result.rows.length && <p className="px-5 py-8 text-muted-foreground">Nada no intervalo consultado. Faça uma transferência e ela aparece aqui.</p>}
    {result.rows.length > 0 && <><ul className="divide-y divide-border">{result.rows.map(row => <li key={row.hash}><Row row={row} /></li>)}</ul>{result.refusal && <div className="border-t border-border"><Row row={result.refusal} highlighted /></div>}</>}
    {result.done && !result.failed && result.rows.length > 0 && !result.refusal &&!result.rows.some(row => row.refusal) && <p className="border-t border-border px-5 py-3 text-muted-foreground">Nenhuma recusa no intervalo consultado.</p>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-2 text-xs text-muted-foreground"><span className="max-w-xs">Uma chamada direta que o contrato recusa não deixa registro, por isso não aparece nesta lista.</span><Link className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline" href="/evidencias">Ver todas as evidências</Link></div>
  </section>;
}
