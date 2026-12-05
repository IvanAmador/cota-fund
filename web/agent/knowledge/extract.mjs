import { createHash } from "node:crypto";

const sha = text => createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
const line = (text, pos) => text.slice(0, pos).split("\n").length;
const slug = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const riskStopwords = new Set("a o as os de da do das dos e em um uma para por com no na nos nas que pode os ao aos".split(" "));
function riskSlug(text) {
  const words = slug(text).split("-").filter(word => word && !riskStopwords.has(word)).slice(0, 5);
  return words.join("-") || "item";
}

// Preserve offsets and newlines while hiding comments and quoted strings from the scanner.
function mask(text) {
  return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, s => s.replace(/[^\n]/g, " "));
}
function docStart(content, position) {
  const before = content.slice(0, position);
  const match = before.match(/(?:^[ \t]*\/\/\/[^\n]*\n|^[ \t]*\/\*\*[\s\S]*?\*\/[ \t]*\n)+[ \t]*$/m);
  return match && match.index + match[0].length === before.length ? match.index : position;
}
export function extractChunks({ path, content }) {
  content = content.replace(/\r\n/g, "\n");
  const clean = mask(content), result = [], counts = new Map(), hash = sha(content);
  const token = /\b(?:abstract\s+contract|contract|interface|library)\s+([A-Za-z_]\w*)|\b(function|event|error)\s+([A-Za-z_]\w*)|[{};]/g;
  let depth = 0, contract = "", contractDepth = 0, pending = "", match;
  while ((match = token.exec(clean))) {
    if (match[1] && depth === 0) { pending = match[1]; continue; }
    if (match[0] === "{") { depth++; if (pending) { contract = pending; contractDepth = depth; pending = ""; } continue; }
    if (match[0] === "}") { if (depth === contractDepth) { contract = ""; contractDepth = 0; } depth--; continue; }
    if (!match[2] || !contract || depth !== contractDepth) continue;
    const kind = match[2], name = match[3], start = docStart(content, match.index);
    let end = token.lastIndex, bodyDepth = 0, foundBody = false;
    for (; end < clean.length; end++) {
      const c = clean[end];
      if (c === "{") { foundBody = true; bodyDepth++; }
      else if (c === "}" && foundBody && --bodyDepth === 0) { end++; break; }
      else if (c === ";" && !foundBody) { end++; break; }
    }
    const base = `${contract}.${kind}.${name}`, count = (counts.get(base) || 0) + 1;
    counts.set(base, count);
    result.push({ id: base + (count > 1 ? `#${count}` : ""), kind, contract, name, file: path.replace(/\\/g, "/"), startLine: line(content, start), endLine: line(content, end - 1), sourceSha: hash, text: content.slice(start, end).trim() });
    token.lastIndex = end;
  }
  return result;
}
const addresses = { FundToken: "fund0_token", LockupModule: "fund0_lockup", MaxBalanceModule: "fund0_maxBalance", JurisdictionModule: "fund0_jurisdiction", SecondaryMarket: "market", IdentityRegistry: "registry", MockUSD: "usd", FundFactory: "factory", FundNav: "fund0_fundNav", Subscription: "fund0_subscription", Attestation: "fund0_attestation", ModularCompliance: "fund0_compliance", NavOracle: "fund0_fallbackOracle", NavRouter: "fund0_router" };
function markdownChunks(content, kind, file) {
  content = content.replace(/\r\n/g, "\n");
  const lines = content.split("\n"), hash = sha(content), result = [], used = new Map();
  let active = false;
  for (let i = 0; i < lines.length; i++) {
    if (kind === "risk" && /^#{1,3} /.test(lines[i])) active = /^### (Poderes administrativos do emissor|Riscos aceitos)\s*$/.test(lines[i]);
    const heading = (kind === "rule" || kind === "contract") && /^## (.+)$/.exec(lines[i]);
    const item = kind === "risk" && active && /^- (.+)$/.exec(lines[i]);
    if (!heading && !item) continue;
    if (item && /^\(removido\)/i.test(item[1])) continue;
    const start = i, name = (heading || item)[1];
    if (heading) while (i + 1 < lines.length && !/^## /.test(lines[i + 1])) i++;
    while (i > start && !lines[i].trim()) i--;
    const base = (kind === "risk" ? riskSlug(name) : slug(name)) || "item", count = (used.get(base) || 0) + 1;
    used.set(base, count);
    const text = lines.slice(start, i + 1).join("\n");
    const address = kind === "contract" ? /0x[0-9a-fA-F]{40}/.exec(text)?.[0] : undefined;
    result.push({ id: `${kind}.${base}${count > 1 ? `-${count}` : ""}`, kind, contract: "", name, file, startLine: start + 1, endLine: i + 1, sourceSha: hash, text, ...(address ? { address } : {}) });
  }
  return result;
}
export function buildKnowledge({ sources, deployment, readme, rules, contracts = "" }) {
  const chunks = sources.flatMap(extractChunks).map(chunk => {
    const address = deployment[addresses[chunk.contract]];
    return typeof address === "string" && /^0x[0-9a-fA-F]{40}$/.test(address) ? { ...chunk, address } : chunk;
  });
  return [...chunks, ...markdownChunks(rules, "rule", "agent/knowledge/rules.md"), ...markdownChunks(readme, "risk", "README.md"), ...markdownChunks(contracts, "contract", "agent/knowledge/contracts.md")].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
