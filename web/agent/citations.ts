export type Segment = { type: "text"; text: string } | { type: "cite"; id: string; valid: boolean };
export function parseCitations(text: string, retrievedIds: ReadonlySet<string>): Segment[] {
  const result: Segment[] = [];
  const pattern = /\[\[src:([A-Za-z0-9_.#-]+)\]\]/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    if (index > last) result.push({ type: "text", text: text.slice(last, index) });
    result.push({ type: "cite", id: match[1], valid: retrievedIds.has(match[1]) });
    last = index + match[0].length;
  }
  if (last < text.length) result.push({ type: "text", text: text.slice(last) });
  return result;
}
export function citationUrl(chunk: { address?: string }, explorerBase: string | null): string | null {
  if (!explorerBase || !chunk.address || !/^0x[0-9a-fA-F]{40}$/.test(chunk.address)) return null;
  try {
    const base = new URL(explorerBase);
    if (base.protocol !== "https:" || base.username || base.password) return null;
    const url = new URL(`/address/${chunk.address}#code`, base);
    return url.protocol === "https:" && url.host === base.host ? url.href : null;
  } catch { return null; }
}
