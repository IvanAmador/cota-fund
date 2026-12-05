import { citationUrl } from "@/agent/citations";
import { explorerBase } from "@/lib/chain";
import { sourceLabel } from "./card-view";
export function SourceChip({ id, source }: { id: string; source?: { address?: string; contract?: string; name?: string } }) {
  const url = source ? citationUrl(source, explorerBase()) : null;
  const label = sourceLabel(id, source);
  return url ? <a className="inline-block rounded border px-2 py-1 text-xs underline" href={url} target="_blank" rel="noreferrer" title="Fonte recuperada; a fundamentação da resposta não é verificada">{label}</a> : <span className="inline-block rounded border px-2 py-1 text-xs" title="Fonte recuperada; a fundamentação da resposta não é verificada">{label}</span>;
}
