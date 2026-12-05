import { parseCitations, type Segment } from "@/agent/citations";
import type { ReactNode } from "react";
import { SourceChip } from "./cards/SourceChip";
import { parseMarkdown, type InlineNode } from "./markdown";

type Source = { address?: string; contract?: string; name?: string };
export function Markdown({ segments, sources }: { segments: Segment[]; sources: ReadonlyMap<string, Source> }) {
  const validIds = new Set(segments.flatMap(segment => segment.type === "cite" && segment.valid ? [segment.id] : []));
  const raw = segments.map(segment => segment.type === "text" ? segment.text : `[[src:${segment.id}]]`).join("");
  function citations(text: string) {
    return parseCitations(text, validIds).map((segment, i) => segment.type === "text" ? segment.text : segment.valid ? <SourceChip key={i} id={segment.id} source={sources.get(segment.id)} /> : <span key={i}>fonte não verificada</span>);
  }
  function render(nodes: InlineNode[]): ReactNode {
    return nodes.map((node, i) => node.type === "text" ? <span key={i}>{citations(node.text)}</span> : node.type === "code" ? <code key={i} className="rounded bg-[var(--surface-sunken)] px-1">{citations(node.text)}</code> : node.type === "strong" ? <strong key={i}>{render(node.children)}</strong> : node.type === "em" ? <em key={i}>{render(node.children)}</em> : <a key={i} href={node.href} rel="noopener" className="underline">{render(node.children)}</a>);
  }
  return <div className="min-w-0 space-y-3">{parseMarkdown(raw).map((block, i) => {
    if (block.type === "paragraph") return <p key={i} className="whitespace-pre-wrap">{render(block.children)}</p>;
    if (block.type === "heading") return block.level <= 2 ? <h3 key={i} className="text-base font-semibold">{render(block.children)}</h3> : <h4 key={i} className="text-sm font-semibold">{render(block.children)}</h4>;
    if (block.type === "thematicBreak") return <hr key={i} className="border-[var(--border-subtle)]" />;
    if (block.type === "codeBlock") return <pre key={i} className="scroll-thin max-w-full overflow-x-auto rounded bg-[var(--surface-sunken)] p-3"><code>{block.text}</code></pre>;
    if (block.type === "table") return <div key={i} className="scroll-thin max-w-full overflow-x-auto"><table className="w-full border-collapse text-sm"><thead className="bg-[var(--surface-sunken)]"><tr>{block.header.map((cell, j) => <th key={j} scope="col" style={{ textAlign: block.alignments[j] }} className="border border-[var(--border-subtle)] px-3 py-2 font-semibold">{render(cell)}</th>)}</tr></thead><tbody>{block.rows.map((row, j) => <tr key={j}>{row.map((cell, k) => <td key={k} style={{ textAlign: block.alignments[k] }} className="border border-[var(--border-subtle)] px-3 py-2">{render(cell)}</td>)}</tr>)}</tbody></table></div>;
    return block.ordered ? <ol key={i} className="list-decimal space-y-1 pl-6">{block.items.map((item, j) => <li key={j}>{render(item)}</li>)}</ol> : <ul key={i} className="list-disc space-y-1 pl-6">{block.items.map((item, j) => <li key={j}>{render(item)}</li>)}</ul>;
  })}</div>;
}
