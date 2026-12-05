"use client";
import { useCallback, useEffect, useState } from "react";
import { publicClient } from "@/lib/contracts/clients";
import { dataSaoPaulo } from "@/lib/cambio/convert";
import { buscarTaxas } from "@/lib/cambio/historico-client";
import type { TaxaDia } from "@/lib/cambio/types";
import { comHorarios } from "@/lib/portfolio-brl";
import type { CostEvent } from "@/lib/portfolio-pnl";

type State = { status: "idle" | "loading" | "ready" | "error"; taxas: Record<string, TaxaDia>; byFund: Record<number, CostEvent[]> };
const initial: State = { status: "idle", taxas: {}, byFund: {} };
export function useCustoBrl(byFund: Record<number, CostEvent[]>, enabled = true, persona = ""): State & { retry(): void } {
  const [state, setState] = useState<State>(initial);
  const [source, setSource] = useState<{ byFund: Record<number, CostEvent[]>; persona: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!enabled) { setState(initial); return; }
    const controller = new AbortController();
    setSource({ byFund, persona });
    setState({ ...initial, status: "loading" });
    void (async () => {
      try {
        const events = await comHorarios(byFund, async block => Number((await publicClient().getBlock({ blockNumber: block })).timestamp), controller.signal);
        const datas = [...new Set(Object.values(events).flatMap(list => list.flatMap(event => event.kind === "buy" && event.timestamp ? [dataSaoPaulo(event.timestamp)] : [])))];
        const hoje = dataSaoPaulo(Date.now() / 1000);
        const taxas = await buscarTaxas(datas.filter(data => data >= "2026-11-01" && data <= hoje), controller.signal);
        if (!controller.signal.aborted) setState({ status: "ready", taxas, byFund: events });
      } catch { if (!controller.signal.aborted) setState({ ...initial, status: "error" }); }
    })();
    return () => controller.abort();
  }, [byFund, enabled, persona, attempt]);
  return { ...(enabled && source?.byFund === byFund && source.persona === persona ? state : initial), retry };
}
