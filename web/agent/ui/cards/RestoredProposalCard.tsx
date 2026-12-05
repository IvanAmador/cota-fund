"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import type { MarketStep } from "@/agent/guards/intent";
import { Badge } from "@/components/ui/badge";
import { TxLinks } from "@/components/TxLinks";
import { proposalStore, type RecordState } from "../proposal-store";
import { restoredProposalState, restoredProposalView, stepStatusView } from "./card-view";

export function RestoredProposalCard({ proposalId, steps, title, history = "/carteira" }: { proposalId: string; steps?: MarketStep[]; title?: string; history?: "/carteira" | "/mercado" }) {
  const snapshot = () => JSON.stringify(proposalStore.matching(proposalId));
  const serialized = useSyncExternalStore(proposalStore.subscribe, snapshot, snapshot);
  const records = new Map<string, RecordState>(JSON.parse(serialized));
  const sent = restoredProposalState(Array.from(records.values()));
  const items = steps ? steps.map(step => ({ id: `${proposalId}:${step.id}`, label: step.label })) : [{ id: proposalId, label: "Transferência" }];
  for (const id of records.keys()) if (!items.some(item => item.id === id)) items.push({ id, label: "Transação" });
  return <section className="min-w-0 space-y-3 break-words rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4">
    {title && <h3 className="font-semibold">{title}</h3>}
    {!sent ? <><p className="text-sm">{restoredProposalView().message}</p><Link className="inline-flex min-h-11 items-center rounded border border-[var(--border-subtle)] px-3 text-sm" href={history}>{history === "/mercado" ? "Abrir mercado" : "Abrir carteira"}</Link></> : <ol className="space-y-3">{items.map(item => {
      const record = records.get(item.id);
      const state = record?.state ?? { phase: "idle" as const };
      const status = stepStatusView(state, !state.sent && state.phase !== "success");
      return <li key={item.id} className="space-y-2"><div className="flex flex-wrap justify-between gap-2"><span>{item.label}</span><Badge variant={status.variant}>{status.label}</Badge></div>{state.message && <p className="text-sm">{state.message}</p>}<TxLinks compact entries={record?.entries ?? []} /></li>;
    })}</ol>}
  </section>;
}
