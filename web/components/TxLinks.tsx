import type { TxEntry } from "@/lib/tx-log";
import { explorerTx } from "@/lib/chain";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Clock3, XCircle } from "lucide-react";

const STATUS = { pending: { variant: "pendente", text: "Aguardando", Icon: Clock3 }, success: { variant: "permitido", text: "Confirmada", Icon: CheckCircle2 }, reverted: { variant: "bloqueado", text: "Revertida", Icon: XCircle } } as const;

/** Uma linha por transação, com link para o explorador (na rede local mostra só o hash). */
export function TxLinks({ entries, title = "Transações desta operação", compact = false }: { entries: readonly TxEntry[]; title?: string; compact?: boolean }) {
  if (!entries.length) return null;
  // compact: dentro de um cartão que já tem moldura e título, sobra só a linha da transação.
  return <section className={compact ? "min-w-0 text-sm" : "min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-4"} aria-label={title} aria-live="polite">
    {!compact && <h3 className="text-base font-semibold">{title}</h3>}
    <ul className={`flex list-none flex-col gap-3 p-0 ${compact ? "" : "mt-3"}`}>
      {entries.map((entry) => {
        const href = explorerTx(entry.hash);
        const { variant, text, Icon } = STATUS[entry.status];
        const short = `${entry.hash.slice(0, 10)}…${entry.hash.slice(-8)}`;
        return <li key={entry.id} className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge variant={variant}><Icon aria-hidden="true" />{text}</Badge>
          {!compact && <span className="min-w-0">{entry.label}</span>}
          {href
            ? <a className="min-w-0 break-all font-mono text-sm text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]" href={href} target="_blank" rel="noreferrer" title={entry.hash}>{short} ↗</a>
            : <span className="min-w-0 break-all font-mono text-sm" title="Rede local: sem explorador">{entry.hash}</span>}
        </li>;
      })}
    </ul>
  </section>;
}
