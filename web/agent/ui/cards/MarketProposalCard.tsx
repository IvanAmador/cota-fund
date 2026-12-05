"use client";
import { Valor, OrigemCambio } from "@/components/Valor";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { MarketIntent } from "@/agent/guards/intent";
import { useSession } from "@/lib/session";
import { getPersona, personaAddress } from "@/lib/personas";
import { chain } from "@/lib/chain";
import { formatUsd } from "@/lib/market-view";
import { Button } from "@/components/ui/button";
import { TxLinks } from "@/components/TxLinks";
import { createConfirmFlow } from "../proposal-flow";
import { canConfirm, PROPOSAL_TTL_MS } from "../proposal-machine";
import { proposalStore } from "../proposal-store";
import { AcceptanceRefusal, executeMarketStep, marketStepKey, nextActionableStep, revalidateMarketStep, simulateAfterApproval, simulateMarketStep } from "../market-steps";
import { realReadDeps } from "@/agent/tools/read/deps";
import { acceptanceView, confirmLabel, approvalNotice, marketOverallStatusView, marketTitle, marketTotal, stepStatusView } from "./card-view";
import { RestoredProposalCard } from "./RestoredProposalCard";
import { MarketProposalView } from "./MarketProposalView";
import { marketRows } from "./market-rows";

type Props = { intent: MarketIntent; active: boolean; proposalId: string; restored?: boolean };

export function MarketProposalCard(props: Props) {
  if (props.restored) return <RestoredProposalCard proposalId={props.proposalId} steps={props.intent.steps} title={marketTitle(props.intent)} history="/mercado" />;
  return <LiveMarketProposalCard {...props} />;
}

function LiveMarketProposalCard({ intent, active, proposalId }: Props) {
  const session = useSession();
  const account = personaAddress(session.persona);
  const matches = account.toLowerCase() === intent.from.toLowerCase() && chain.id === intent.chainId;
  const current = useRef({ active, account, persona: session.persona });
  current.current = { active, account, persona: session.persona };
  const snapshot = () => JSON.stringify(intent.steps.map(step => proposalStore.get(`${proposalId}:${step.id}`)));
  useSyncExternalStore(proposalStore.subscribe, snapshot, snapshot);
  const records = intent.steps.map(step => proposalStore.get(`${proposalId}:${step.id}`));
  const index = nextActionableStep(intent.steps, records.map(record => record.state));
  const step = index === null ? undefined : intent.steps[index];
  const afterApproval = index !== null && index > 0 && step?.action === "accept" && ["fundApprove", "usdApprove"].includes(intent.steps[index - 1].action) && records[index - 1].state.phase === "success" && !!records[index - 1].state.sent;
  const id = step ? `${proposalId}:${step.id}` : "";
  const key = step ? marketStepKey(intent, step.id, account) : "";
  const originalKey = step ? marketStepKey(intent, step.id, intent.from) : "";
  const [now, setNow] = useState(Date.now());
  const [role, setRole] = useState<string | null>(null);
  const [roleFailed, setRoleFailed] = useState(false);

  useEffect(() => {
    const accept = intent.steps.find(item => item.action === "accept");
    if (!accept) return;
    let alive = true;
    setRole(null);
    setRoleFailed(false);
    void realReadDeps.order(BigInt(accept.args.id)).then(order => { if (alive) { if (order) setRole(order.side === 0 ? "Comprador" : "Vendedor"); else setRoleFailed(true); } }).catch(() => { if (alive) setRoleFailed(true); });
    return () => { alive = false; };
  }, [intent]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    current.current.active = active;
    // O motivo (substituída ou conta trocada) aparece uma vez só, na nota do cartão.
    if (!active || !matches) proposalStore.expireAll([proposalId], "");
    return () => { current.current.active = false; };
  }, [active, matches, proposalId]);
  useEffect(() => {
    if (!step || !active || !matches || key !== originalKey) return;
    const record = proposalStore.get(id);
    if (record.consumed || record.locked || (record.state.phase !== "idle" && !(record.state.phase === "simulating" && record.state.key === key))) return;
    let alive = true;
    proposalStore.dispatch(id, { type: "SIMULATE", key });
    void (async () => {
      try {
        let skipped: string | undefined;
        await simulateAfterApproval(afterApproval, async () => {
          const checked = await revalidateMarketStep(intent, step);
          if (!checked.ok) throw new AcceptanceRefusal(checked.message, checked.allowanceShort ? "FUNDS_ALLOWANCE" : undefined);
          if (checked.skip) { skipped = checked.message; return; }
          if (alive) await simulateMarketStep(intent, step);
        });
        if (alive && skipped) { proposalStore.dispatch(id, { type: "SKIP", message: skipped }); return; }
        if (alive) proposalStore.dispatch(id, { type: "SIMULATE_OK", key, at: Date.now() });
      } catch (error) { if (alive) proposalStore.dispatch(id, { type: "SIMULATE_FAIL", key, message: error instanceof AcceptanceRefusal ? error.message : "Não foi possível verificar." }); }
    })();
    return () => { alive = false; };
  }, [active, matches, id, key, originalKey, intent, step, afterApproval]);

  const confirm = async () => {
    if (!step || !active || !matches || !proposalStore.acquire(id)) return;
    const flow = createConfirmFlow<MarketIntent>({
      currentKey: () => current.current.active && chain.id === intent.chainId ? marketStepKey(intent, step.id, current.current.account) : "desatualizada",
      now: Date.now,
      onSending: (flowKey, at) => proposalStore.consume(id, flowKey, at),
      revalidate: async i => {
        let checked: Awaited<ReturnType<typeof revalidateMarketStep>>;
        try { checked = await simulateAfterApproval(afterApproval, async () => { const result = await revalidateMarketStep(i, step); if (!result.ok && result.allowanceShort) throw new AcceptanceRefusal(result.message, "FUNDS_ALLOWANCE"); return result; }); }
        catch (error) { return { ok: false, message: error instanceof AcceptanceRefusal ? error.message : "Não foi possível verificar." }; }
        if (checked.ok && checked.skip) {
          if (current.current.active && current.current.account.toLowerCase() === i.from.toLowerCase()) proposalStore.dispatch(id, { type: "SKIP", message: checked.message });
          return { ok: false, message: checked.message };
        }
        return checked;
      },
      simulate: async i => { try { await simulateAfterApproval(afterApproval, () => simulateMarketStep(i, step)); return { ok: true }; } catch (error) { return { ok: false, message: error instanceof AcceptanceRefusal ? error.message : "Não foi possível verificar." }; } },
      send: async (i, observe) => {
        if (!current.current.active || current.current.account.toLowerCase() !== i.from.toLowerCase()) throw new Error("A conta ativa mudou.");
        let hash: `0x${string}` | undefined;
        await executeMarketStep(i, step, current.current.persona, {
          onHash: value => { hash = value; proposalStore.dispatch(id, { type: "HASH", hash: value }, step.label); observe(value, "pending"); },
          onResult: status => { proposalStore.dispatch(id, { type: "RESULT", status }); if (hash) observe(hash, status); },
          onRefused: message => proposalStore.dispatch(id, { type: "REFUSED", message }),
        });
      },
    }, i => marketStepKey(i, step.id, i.from));
    try {
      const result = await flow.confirm(intent, proposalStore.get(id).state);
      if (result.phase === "stale" && result.message === "Proposta expirada, peça de novo.") proposalStore.dispatch(id, { type: "EXPIRE", message: result.message });
      else if (result.phase === "stale") proposalStore.expireAll([proposalId], "");
      else if (result.phase === "failed") proposalStore.dispatch(id, { type: "ERROR", message: result.message === "Não foi possível verificar ou enviar a transferência." ? "Não foi possível verificar ou enviar a transação." : result.message ?? "Não foi possível verificar." });
      else if (result.phase === "pending" && result.message) proposalStore.dispatch(id, { type: "WAIT_ERROR", message: result.message });
    } finally { proposalStore.release(id); }
  };

  const summary = intent.summary;
  const notice = approvalNotice(summary);
  const acceptStep = intent.steps.find(item => item.action === "accept");
  const acceptance = intent.op === "accept" && acceptStep ? acceptanceView(summary, acceptStep.args) : null;
  const isExpired = (state: (typeof records)[number]["state"]) => state.phase === "ready" && state.readyAt !== undefined && now - state.readyAt > PROPOSAL_TTL_MS;
  const overall = marketOverallStatusView(active, matches, index, records.map(record => record.state), index !== null && isExpired(records[index].state));
  const rows = marketRows(summary, intent.op, { name: getPersona(session.persona)?.completo ?? "Conta ativa", address: account }, role ?? (roleFailed ? "Não foi possível verificar." : "Consultando…"));
  const priceUsd6 = summary.priceUsd6 && /^\d+$/.test(summary.priceUsd6) ? BigInt(summary.priceUsd6) : null;
  const displayRows = rows.map(row => row.term === "Preço por cota" && priceUsd6 !== null ? { ...row, value: <Valor tipo="transacao" usd6={priceUsd6} tusd={`${formatUsd(priceUsd6)}`} /> } : row);
  const total = marketTotal(intent.op, summary, role, acceptance);
  const totalView = total ? { label: total.label, note: total.note, value: <Valor tipo="transacao" usd6={total.usd6} tusd={formatUsd(total.usd6)} /> } : null;
  const footnote = records.some(record => record.state.sent) ? null : !active ? "Substituída por uma proposta mais recente." : !matches ? "Proposta desatualizada para a conta ativa." : index === null ? null : "Nada é enviado sem a sua confirmação.";
  return <MarketProposalView title={marketTitle(intent)} status={overall} rows={displayRows} total={totalView} notice={notice} footnote={footnote} steps={intent.steps.map((item, position) => {
    const record = records[position];
    const state = record.state;
    return {
      id: item.id,
      title: item.label,
      status: stepStatusView(state, position !== index && state.phase !== "success", index !== null && position > index ? index + 1 : undefined, isExpired(state)),
      message: state.message || undefined,
      expired: isExpired(state),
      action: position === index && active && matches && !record.consumed ? <Button className="min-h-11 w-full" disabled={record.locked || !canConfirm(state, key, now)} onClick={() => void confirm()}>{confirmLabel(position, intent.steps.length)}</Button> : undefined,
      footer: <TxLinks compact entries={record.entries} />,
    };
  })}>
    {acceptance && <div className="min-w-0 space-y-2 break-words text-sm"><h4 className="font-semibold">Cotação</h4><dl className="space-y-1">{acceptance.rows.map(row => <div key={row.label} className="flex items-start justify-between gap-3"><dt className="min-w-0">{row.label}</dt><dd className="text-right"><Valor tipo="transacao" usd6={row.value} tusd={`${formatUsd(row.value)}`} /></dd></div>)}</dl><p>Paga no máximo <Valor inline tipo="transacao" usd6={acceptance.maxBuyerPays} tusd={`${formatUsd(acceptance.maxBuyerPays)}`} /> / Recebe no mínimo <Valor inline tipo="transacao" usd6={acceptance.minSellerReceives} tusd={`${formatUsd(acceptance.minSellerReceives)}`} /></p></div>}
    <p className="text-xs text-[var(--ink-muted)]"><OrigemCambio /></p>
  </MarketProposalView>;
}
