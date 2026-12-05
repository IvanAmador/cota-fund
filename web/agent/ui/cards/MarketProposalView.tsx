import type { ReactNode } from "react";
import { stepHeading } from "./card-view";
import { Badge } from "@/components/ui/badge";

export interface MarketViewRow { term: string; value: ReactNode; wide?: boolean; secondary?: boolean }
export interface MarketViewStep { id: string; title: string; status: { label: string; variant: "permitido" | "bloqueado" | "pendente" | "desatualizado" | "neutro" }; message?: string; expired?: boolean; action?: ReactNode; footer?: ReactNode }

function Rows({ rows }: { rows: MarketViewRow[] }) {
  return <dl className="grid min-w-0 grid-cols-2 gap-3 text-sm">{rows.map(row => <div key={row.term} className="min-w-0"><dt className="text-xs text-[var(--ink-muted)]">{row.term}</dt><dd className={row.wide ? "break-all" : "break-words"}>{row.value}</dd></div>)}</dl>;
}

export function MarketProposalView({ title, status, rows, total, children, notice, steps, footnote }: { title: string; status: MarketViewStep["status"]; rows: MarketViewRow[]; total?: { label: string; value: ReactNode; note?: string } | null; children?: ReactNode; notice?: string | null; steps: MarketViewStep[]; footnote?: string | null }) {
  const secondary = rows.filter(row => row.secondary);
  return <section className="min-w-0 space-y-4 break-words rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4">
    <header className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 break-words font-semibold text-balance">{title}</h3><Badge variant={status.variant}>{status.label}</Badge></header>
    {total && <div className="rounded-sm border border-[var(--border-subtle)] p-3"><p className="text-xs text-[var(--ink-muted)]">{total.label}</p><div className="font-mono text-xl font-semibold tabular-nums">{total.value}</div>{total.note && <p className="mt-1 text-xs text-[var(--ink-muted)]">{total.note}</p>}</div>}
    <Rows rows={rows.filter(row => !row.secondary)} />
    {notice && <p className="text-sm">{notice}</p>}
    <ol className="space-y-3" aria-live="polite">{steps.map((step, position) => <li key={step.id} className="min-w-0 space-y-2 rounded-sm border border-[var(--border-subtle)] p-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><p className="min-w-0 break-words font-semibold">{stepHeading(position, steps.length, step.title)}</p><Badge variant={step.status.variant}>{step.status.label}</Badge></div>
      {step.message && <p className="break-words text-sm">{step.message}</p>}
      {step.expired && <p className="text-sm">Proposta expirada, peça de novo.</p>}
      {step.action}
      {step.footer}
    </li>)}</ol>
    <div aria-live="polite" className="text-sm text-[var(--ink-muted)]">{footnote}</div>
    {(secondary.length > 0 || children) && <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center underline">Detalhes da operação</summary><div className="space-y-3 pt-2">{children}{secondary.length > 0 && <Rows rows={secondary} />}</div></details>}
  </section>;
}
