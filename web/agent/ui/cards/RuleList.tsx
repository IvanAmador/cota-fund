import { Check, X } from "lucide-react";
import type { LinhaPrevia } from "@/lib/explain";
import { Skeleton } from "@/components/ui/skeleton";

export function RuleList({ rows, loading = false }: { rows: LinhaPrevia[] | null; loading?: boolean }) {
  if (!rows) return loading ? <div className="space-y-3" aria-label="Carregando prévia">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-5 w-full" />)}</div> : <p className="text-sm text-[var(--ink-muted)]">Não foi possível verificar a prévia.</p>;
  return <ul className="space-y-2">{rows.map(row => <li key={row.id} className="flex gap-2 text-sm">
    {row.estado === "permitido" ? <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-estado-permitido" /> : <X aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-estado-bloqueado" />}
    <div className="min-w-0">{row.estado === "permitido" ? <span>{row.nome}<span className="sr-only">: permitido</span></span> : <span className="font-semibold">{row.nome}: {row.estado}</span>}{row.estado === "bloqueado" && row.explicacao && <p className="mt-1 text-xs text-[var(--ink-muted)]">{row.explicacao.mensagem} {row.explicacao.acao}</p>}</div>
  </li>)}</ul>;
}
