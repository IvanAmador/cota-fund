import { useEffect, useState } from "react";
import { AlertCircle, Check, ChevronDown, Loader2 } from "lucide-react";
import { activitySummary, groupActivities, type ActivityItem } from "./activity";

export function ActivityLog({ items, active }: { items: ActivityItem[]; active: boolean }) {
  const [open, setOpen] = useState(active);
  useEffect(() => { setOpen(active); }, [active]);
  if (!items.length) return null;
  if (!active && items.length === 1 && items[0].state === "done" && items[0].details.length === 0) {
    return <div className="flex min-h-8 items-center gap-1.5 text-xs text-[var(--ink-muted)]"><Check aria-hidden="true" className="h-3.5 w-3.5" />{items[0].label}</div>;
  }
  return <div className="text-xs text-[var(--ink-muted)]">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex min-h-8 items-center gap-1.5 text-left">
      {active ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 motion-safe:animate-spin" /> : <Check aria-hidden="true" className="h-3.5 w-3.5" />}
      {activitySummary(items, active)} <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
    {open && <ol className="ml-1.5 space-y-2 border-l border-[var(--border-subtle)] pl-3">{groupActivities(items).map(item => <li key={item.id} className="relative flex items-start gap-2"><span className="absolute -left-[19px] bg-[var(--surface)]">{item.state === "running" ? <Loader2 aria-label="Em andamento" className="h-3 w-3 motion-safe:animate-spin" /> : item.state === "error" ? <AlertCircle aria-label="Erro" className="h-3 w-3" /> : <Check aria-hidden="true" className="h-3 w-3" />}</span><span>{item.label}{item.state === "error" && " · Não foi possível concluir"}{item.state === "approval" && " · Aguardando aprovação"}{item.details.length > 0 && <span className="opacity-75"> · {item.details.join(" · ")}</span>}</span></li>)}</ol>}
  </div>;
}
