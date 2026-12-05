import type { MarketIntent } from "@/agent/guards/intent";
import { confirmLabel, marketOverallStatusView, marketTitle, stepStatusView } from "@/agent/ui/cards/card-view";
import { marketRows } from "@/agent/ui/cards/market-rows";
import { MarketProposalView } from "@/agent/ui/cards/MarketProposalView";
import { Button } from "@/components/ui/button";
import { chain } from "@/lib/chain";
import { getPersona, personaAddress } from "@/lib/personas";

export function ExemploConversa() {
  const address = personaAddress("B");
  const intent: MarketIntent = {
    kind: "market", op: "sell", chainId: chain.id, fundIndex: 0, from: address, plannedAt: 0,
    summary: { symbol: "CBC", quantity: "2", navUsd6: "20000000", priceUsd6: "20000000", premiumBps: 0, validity: "24h" },
    steps: [{ id: "createSell", action: "createSell", label: "Criar oferta de venda", args: { qty: "2", price: "20000000", validitySecs: "86400" } }],
  };
  const state = { phase: "ready" as const };
  return <div aria-label="Exemplo de conversa com o assistente" className="min-w-0 space-y-4 rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4 text-sm">
    <span className="text-[var(--ink-muted)]">Exemplo de conversa</span>
    <article className="ml-auto max-w-[85%] min-w-0 space-y-2 break-words rounded-2xl bg-[var(--surface)] p-3"><strong className="text-sm">Você</strong><p>Coloque 2 cotas do <span translate="no">CBC</span> à venda pelo valor atual.</p></article>
    <article className="mr-auto w-full min-w-0 space-y-2 break-words rounded-2xl bg-[var(--surface)] p-4"><strong className="text-sm">✦ Assistente</strong><p>Montei a proposta. Confira e confirme.</p>
      <MarketProposalView title={marketTitle(intent)} status={marketOverallStatusView(true, true, 0, [state])} rows={marketRows(intent.summary, intent.op, { name: getPersona("B")?.completo ?? "Conta ativa", address })} steps={intent.steps.map((step, position) => ({
        id: step.id,
        title: step.label,
        status: stepStatusView(state, false),
        action: <Button className="min-h-11 w-full pointer-events-none" tabIndex={-1} aria-disabled="true">{confirmLabel(position, intent.steps.length)}</Button>,
      }))} />
    </article>
  </div>;
}
