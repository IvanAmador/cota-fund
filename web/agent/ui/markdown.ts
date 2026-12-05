export type InlineNode = { type: "text"; text: string } | { type: "code"; text: string } | { type: "strong"; children: InlineNode[] } | { type: "em"; children: InlineNode[] } | { type: "link"; href: string; children: InlineNode[] };
export type MarkdownBlock = { type: "paragraph"; children: InlineNode[] } | { type: "list"; ordered: boolean; items: InlineNode[][] } | { type: "heading"; level: number; children: InlineNode[] } | { type: "codeBlock"; text: string } | { type: "thematicBreak" } | { type: "table"; alignments: ("left" | "center" | "right")[]; header: InlineNode[][]; rows: InlineNode[][][] };

export function safeLink(href: string): boolean {
  if (/[\s\u0000-\u001f\u007f\\]/.test(href)) return false;
  if (href.startsWith("/") && !href.startsWith("//")) return true;
  try { const url = new URL(href); return url.protocol === "https:" && !!url.hostname && !url.username && !url.password; } catch { return false; }
}

function inline(text: string, depth = 0): InlineNode[] {
  const nodes: InlineNode[] = [];
  const addText = (value: string) => { if (!value) return; const last = nodes[nodes.length - 1]; if (last?.type === "text") last.text += value; else nodes.push({ type: "text", text: value }); };
  if (depth > 8) return [{ type: "text", text }];
  const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`|\[([^\]\n]+)\]\(([^\s()]*)\)/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    addText(text.slice(start, match.index));
    if (match[1] !== undefined) nodes.push({ type: "strong", children: inline(match[1], depth + 1) });
    else if (match[2] !== undefined) nodes.push({ type: "em", children: inline(match[2], depth + 1) });
    else if (match[3] !== undefined) nodes.push({ type: "code", text: match[3] });
    else if (safeLink(match[5])) nodes.push({ type: "link", href: match[5], children: inline(match[4], depth + 1) });
    else addText(match[0]);
    start = match.index + match[0].length;
  }
  addText(text.slice(start));
  return nodes;
}

export function parseMarkdown(text: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  const flush = () => { if (paragraph.length) { blocks.push({ type: "paragraph", children: inline(paragraph.join("\n")) }); paragraph = []; } };
  const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { flush(); continue; }
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      while (i + 1 < lines.length && !/^\s*```\s*$/.test(lines[i + 1])) code.push(lines[++i]);
      if (i + 1 < lines.length) i++;
      blocks.push({ type: "codeBlock", text: code.join("\n") });
      continue;
    }
    const heading = line.match(/^\s{0,3}(#{1,4})\s+(.+?)\s*$/);
    if (heading) { flush(); blocks.push({ type: "heading", level: heading[1].length, children: inline(heading[2]) }); continue; }
    if (/^\s*---\s*$/.test(line)) { flush(); blocks.push({ type: "thematicBreak" }); continue; }
    if (line.includes("|") && i + 1 < lines.length && /^[\s|:-]+$/.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const header = cells(line), separators = cells(lines[i + 1]);
      const rawRows: string[] = [];
      let end = i + 2;
      while (end < lines.length && lines[end].trim() && lines[end].includes("|")) rawRows.push(lines[end++]);
      const rows = rawRows.map(cells);
      if (header.length === separators.length && separators.every(cell => /^:?-{3,}:?$/.test(cell)) && rows.every(row => row.length === header.length)) {
        flush();
        blocks.push({ type: "table", alignments: separators.map(cell => cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "left"), header: header.map(cell => inline(cell)), rows: rows.map(row => row.map(cell => inline(cell))) });
      } else paragraph.push(line, lines[i + 1], ...rawRows);
      i = end - 1;
      continue;
    }
    const match = line.match(/^\s*(-|\d+\.)\s+(.+)$/);
    if (match) {
      flush();
      const ordered = match[1] !== "-";
      const last = blocks[blocks.length - 1];
      if (last?.type === "list" && last.ordered === ordered) last.items.push(inline(match[2]));
      else blocks.push({ type: "list", ordered, items: [inline(match[2])] });
    } else paragraph.push(line);
  }
  flush();
  return blocks;
}
