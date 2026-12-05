import type { UIMessage } from "ai";
import { isMarketProposalPart, messageToView, proposalIdOf } from "./messages";
import { PreviewCard } from "./cards/PreviewCard";
import { FundCard } from "./cards/FundCard";
import { PortfolioCard } from "./cards/PortfolioCard";
import { Copy } from "lucide-react";
import { Markdown } from "./MarkdownText";
import { TxProposalCard } from "./cards/TxProposalCard";
import { OffersCard } from "./cards/OffersCard";
import { OfferAnalysisCard } from "./cards/OfferAnalysisCard";
import { MarketProposalCard } from "./cards/MarketProposalCard";
import { useEffect, useRef, useState } from "react";
import { toActivityItems } from "./activity";
import { ActivityLog } from "./ActivityLog";
import { TypingDots } from "./TypingDots";
export function MessageList({ messages, busy, onSuggest, restoredMessageIds, recipient = "Rafael" }: { messages: UIMessage[]; busy: boolean; onSuggest: (text: string) => void; restoredMessageIds?: ReadonlySet<string>; recipient?: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [newMessages, setNewMessages] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => { const el = scrollRef.current; if (!el) return; if (atEnd.current) el.scrollTop = el.scrollHeight; else setNewMessages(true); }, [messages, busy]);
  const latestActivity = [...messages].reverse().flatMap(toActivityItems).find(item => item.state === "running" || item.state === "approval");
  const suggestions = ["Quanto tenho hoje, em dólar e em reais?", "Tem alguma oferta de CBC que vale a pena?", "Coloque 1 cota de CBC à venda com 1% de ágio", `Envie 1 cota de CBC para ${recipient}`];
  let lastProposal = "";
  messages.forEach(message => message.parts.forEach(part => {
    if ((part.type === "tool-proposeTransfer" || isMarketProposalPart(part)) && part.state === "output-available" && part.output && typeof part.output === "object" && "status" in part.output && (part.output.status === "proposal" || part.output.status === "rejected")) lastProposal = proposalIdOf(message.id, part.toolCallId);
  }));
  return <div className="flex min-h-0 flex-1 flex-col"><div ref={scrollRef} onScroll={event => { const el = event.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; setNewMessages(!atEnd.current); }} className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-4"><div className="mx-auto max-w-[720px] space-y-4">{messages.length === 0 && <div className="space-y-3"><p>Olá! Como posso ajudar com o CotaFund?</p><div className="flex flex-wrap gap-2">{suggestions.map(text => <button className="min-h-11 rounded-full border px-4 py-2 text-left text-sm" key={text} onClick={() => onSuggest(text)} disabled={busy}>{text}</button>)}</div></div>}{messages.map((message, index) => {
    const ids = new Set<string>(); const sources = new Map<string, { address?: string; contract?: string; name?: string }>(); let searched = false;
    for (const item of message.role === "assistant" ? messages.slice(0, index + 1).reverse() : []) {
      if (item.role === "user" && item !== message) break;
      for (const part of item.parts) if ((part.type === "tool-searchKnowledge" || part.type === "tool-getSnippet") && part.state === "output-available") {
        if (part.type === "tool-searchKnowledge") searched = true;
        const output = Array.isArray(part.output) ? part.output : [part.output];
        for (const entry of output) if (entry && typeof entry === "object" && "id" in entry && typeof entry.id === "string") { ids.add(entry.id); sources.set(entry.id, entry as { address?: string; contract?: string; name?: string }); }
      }
    }
    const blocks = messageToView(message.parts, ids, { restored: restoredMessageIds?.has(message.id) });
    const valid = blocks.some(block => block.type === "text" && block.segments.some(segment => segment.type === "cite" && segment.valid));
return <article key={message.id} className={`min-w-0 space-y-2 break-words ${message.role === "user" ? "ml-auto max-w-[85%] rounded-2xl bg-[var(--surface)] p-3" : "mr-auto w-full rounded-2xl bg-[var(--surface)] p-4"}`}><strong className="text-sm">{message.role === "user" ? "Você" : "✦ Assistente"}</strong>{message.role === "assistant" && <ActivityLog items={toActivityItems(message)} active={busy && index === messages.length - 1} />}{blocks.map((block, i) => block.type === "text" ? block.afterProposal ? <div key={i} className="space-y-1 text-sm text-[var(--ink-muted)]"><p className="text-xs">Dito ao criar a proposta (o estado atual está no cartão):</p><Markdown segments={block.segments} sources={sources} /></div> : <Markdown key={i} segments={block.segments} sources={sources} /> : block.type === "preview" ? <PreviewCard key={i} data={block.data} /> : block.type === "fund" ? <FundCard key={i} data={block.data} /> : block.type === "portfolio" ? <PortfolioCard key={i} data={block.data} /> : block.type === "offers" ? <OffersCard key={i} data={block.data} /> : block.type === "offer-analysis" ? <OfferAnalysisCard key={i} data={block.data} /> : block.type === "market-loading" ? <p key={i}>{busy ? "Consultando mercado…" : "Não foi possível verificar."}</p> : block.type === "market-proposal" ? <MarketProposalCard key={block.toolCallId} proposalId={proposalIdOf(message.id, block.toolCallId)} intent={block.intent} restored={block.restored} active={lastProposal === proposalIdOf(message.id, block.toolCallId)} /> : <TxProposalCard key={block.toolCallId} proposalId={proposalIdOf(message.id, block.toolCallId)} intent={block.intent} restored={block.restored} active={lastProposal === proposalIdOf(message.id, block.toolCallId)} />)}{message.role === "assistant" && message.parts.some(part => part.type === "text" && part.text.trim()) && <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded px-2 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]" onClick={() => { const text = message.parts.filter(part => part.type === "text").map(part => part.text).join("\n").replace(/\[\[src:[^\]]+\]\]/g, ""); void navigator.clipboard.writeText(text).then(() => setCopied(message.id)).catch(() => {}); }}><Copy aria-hidden="true" className="h-4 w-4" />{copied === message.id ? "Copiado" : "Copiar"}</button>}{searched && !valid && !busy && <span className="text-xs">sem fonte verificada</span>}</article>;
  })}{busy && <div className="text-sm" role="status" aria-live="polite"><TypingDots /> <span>{latestActivity ? `${latestActivity.label}…` : <span className="sr-only">Assistente respondendo…</span>}</span></div>}</div></div>{newMessages && <button type="button" onClick={() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; atEnd.current = true; setNewMessages(false); }} aria-label="Ir para o fim" className="min-h-11 w-full shrink-0 border-t bg-[var(--surface-raised)] text-sm">↓ Ir para o fim</button>}</div>;
}
