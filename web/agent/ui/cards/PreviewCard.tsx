import type { PreviewResult } from "@/agent/tools/read/preview";
import { Badge } from "@/components/ui/badge";
import { abbreviateAddress, previewTitle } from "./card-view";
import { RuleList } from "./RuleList";
import { walletName } from "./wallet-name";

export function PreviewCard({ data }: { data: PreviewResult }) {
  if (data.status !== "ok") return <p>Não foi possível verificar.</p>;
  const op = data.operation;
  const name = (address: string) => walletName(address) ?? abbreviateAddress(address);
  return <section className="min-w-0 space-y-4 break-words rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4 [&_li>div]:min-w-0">
    {op && <header className="space-y-1"><h3 className="font-semibold">{previewTitle(op.quantity, op.symbol, name(op.to))}</h3><p className="text-xs text-[var(--ink-muted)]">De {name(op.from)} · destino <span className="font-mono" title={op.to}>{abbreviateAddress(op.to)}</span></p></header>}
    <Badge className="px-3 py-1 text-sm" variant={data.allowed ? "permitido" : "bloqueado"}>{data.allowed ? "Permitido na prévia" : "Bloqueado na prévia"}</Badge>
    <RuleList rows={data.lines} />
    <p className="text-xs text-[var(--ink-muted)]">Só consulta: nada foi enviado. O estado pode mudar antes de um envio.</p>
  </section>;
}
