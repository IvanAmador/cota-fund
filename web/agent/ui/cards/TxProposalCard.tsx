"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { validateTransferIntent, type SerializedIntent, type TransferIntent } from "@/agent/guards/intent";
import { createConfirmFlow } from "../proposal-flow";
import { canConfirm, proposalKey, PROPOSAL_TTL_MS } from "../proposal-machine";
import { proposalStore } from "../proposal-store";
import { useSession } from "@/lib/session";
import { getPersona, personaAddress, PERSONAS } from "@/lib/personas";
import { listGuests } from "@/lib/guests";
import { chain } from "@/lib/chain";
import { fundLabel } from "@/lib/funds";
import { loadFundCatalog } from "@/lib/fund-catalog-core";
import { previewTransfer, sendTransfer, walletData } from "@/lib/contracts/token";
import { fundAddress, publicClient } from "@/lib/contracts/clients";
import { FundTokenAbi } from "@/lib/generated/abis";
import { decodeTransferRestricted } from "@/lib/decode";
import { revertData } from "@/lib/revert-data";
import { explain, montarPrevia, type LinhaPrevia } from "@/lib/explain";
import { TxLinks } from "@/components/TxLinks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowRight, Loader2 } from "lucide-react";
import { abbreviateAddress, formatCountdown, formatGas, proposalStatusView, proposalTitle, ruleListMode } from "./card-view";
import { RestoredProposalCard } from "./RestoredProposalCard";
import { RuleList } from "./RuleList";

function errorMessage(error: unknown): string {
  const data = revertData(error);
  const decoded = data && decodeTransferRestricted(data);
  return decoded ? explain(decoded.code, decoded.data).mensagem : "Não foi possível verificar.";
}
async function simulate(i: TransferIntent): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await publicClient().simulateContract({ address: fundAddress(i.fundIndex), abi: FundTokenAbi, functionName: "transfer", args: [i.to, i.quantity], account: i.from });
    return response.result ? { ok: true } : { ok: false, message: "O contrato recusou a transferência." };
  } catch (error) { return { ok: false, message: errorMessage(error) }; }
}
export function TxProposalCard(props: { intent: SerializedIntent; active: boolean; proposalId: string; restored?: boolean }) {
  if (props.restored) return <RestoredProposalCard proposalId={props.proposalId} title={proposalTitle(props.intent.quantity, fundLabel(props.intent.fundIndex))} />;
  return <LiveTxProposalCard {...props} />;
}
function LiveTxProposalCard({ intent: serialized, active, proposalId }: { intent: SerializedIntent; active: boolean; proposalId: string }) {
  const session = useSession();
  const account = personaAddress(session.persona);
  const persona = getPersona(session.persona);
  const recipient = PERSONAS.find(item => personaAddress(item.id).toLowerCase() === serialized.to.toLowerCase())?.completo ?? listGuests().find(item => item.address.toLowerCase() === serialized.to.toLowerCase())?.name ?? "Endereço externo";
  const intentKey = `${serialized.chainId}:${serialized.fundIndex}:${serialized.from}:${serialized.to}:${serialized.quantity}`;
  const intent = useMemo<TransferIntent>(() => ({ ...serialized, quantity: BigInt(serialized.quantity) }), [intentKey]);
  const key = proposalKey(intent, account);
  const originalKey = proposalKey(intent, intent.from);
  const current = useRef({ account, persona: session.persona, active });
  current.current = { account, persona: session.persona, active };
  const record = useSyncExternalStore(proposalStore.subscribe, () => proposalStore.get(proposalId), () => proposalStore.get(proposalId));
  const { state } = record;
  const [rows, setRows] = useState<LinhaPrevia[] | null>(null);
  const [cost, setCost] = useState("indisponível");
  const [now, setNow] = useState(Date.now());
  const [revision, setRevision] = useState(0);
  const flow = useMemo(() => createConfirmFlow({
    currentKey: () => current.current.active ? proposalKey(intent, current.current.account) : "substituída",
    now: Date.now,
    onSending: (key, at) => proposalStore.consume(proposalId, key, at),
    revalidate: async i => {
      try {
        const [catalog, wallet] = await Promise.all([loadFundCatalog(), walletData(i.fundIndex, i.from)]);
        const checked = validateTransferIntent({ ...i, quantity: i.quantity.toString() }, { from: i.from, fundCount: catalog.length, released: wallet.released, chainId: chain.id });
        return checked.ok && i.chainId === chain.id ? { ok: true } : { ok: false, message: checked.ok ? "Rede inválida." : checked.reason };
      } catch { return { ok: false, message: "Não foi possível verificar." }; }
    },
    simulate,
    send: async (i, observe) => {
      const signer = current.current.persona;
      if (!current.current.active || personaAddress(signer).toLowerCase() !== i.from.toLowerCase()) throw new Error("A conta ativa mudou.");
      await sendTransfer(i.fundIndex, signer, i.to, i.quantity, false, (hash, status) => {
        proposalStore.dispatch(proposalId, { type: "HASH", hash });
        if (status !== "pending") proposalStore.dispatch(proposalId, { type: "RESULT", status });
        observe(hash, status);
      });
    },
  }), [intent, proposalId]);
  useEffect(() => { current.current.active = active; return () => { current.current.active = false; }; }, [active]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let alive = true;
    proposalStore.dispatch(proposalId, { type: "CONTEXT", key: active ? key : "substituída" });
    if (!active || key !== originalKey || intent.chainId !== chain.id || proposalStore.get(proposalId).consumed || proposalStore.get(proposalId).locked) return () => { alive = false; };
    proposalStore.dispatch(proposalId, { type: "SIMULATE", key });
    setRows(null); setCost("indisponível");
    void simulate(intent).then(result => { if (alive) proposalStore.dispatch(proposalId, result.ok ? { type: "SIMULATE_OK", key, at: Date.now() } : { type: "SIMULATE_FAIL", key, message: result.message }); });
    void previewTransfer(intent.fundIndex, intent.from, intent.to, intent.quantity).then(result => { if (alive) setRows(montarPrevia(result.map(item => ({ code: Number(item.code), data: item.data })))); }).catch(() => { if (alive) setRows(null); });
    void Promise.all([publicClient().estimateContractGas({ address: fundAddress(intent.fundIndex), abi: FundTokenAbi, functionName: "transfer", args: [intent.to, intent.quantity], account: intent.from }), publicClient().getGasPrice()]).then(([gas, price]) => { if (alive) setCost(formatGas(gas * price, chain.nativeCurrency.symbol)); }).catch(() => {});
    return () => { alive = false; };
  }, [active, key, originalKey, intent, revision, proposalId]);
  const expired = !record.consumed && ((state.phase === "ready" && state.readyAt !== undefined && now - state.readyAt > PROPOSAL_TTL_MS) || (state.phase === "stale" && state.message === "Proposta expirada, peça de novo."));
  const confirm = async () => {
    if (!proposalStore.acquire(proposalId)) return;
    try {
      const result = await flow.confirm(intent, proposalStore.get(proposalId).state);
      if (result.phase === "stale" && result.message === "Proposta expirada, peça de novo.") proposalStore.dispatch(proposalId, { type: "EXPIRE", message: result.message });
      else if (result.phase === "stale") proposalStore.dispatch(proposalId, { type: "CONTEXT", key: "desatualizada" });
      else if (result.phase === "failed") proposalStore.dispatch(proposalId, { type: "ERROR", message: result.message ?? "Não foi possível verificar." });
      else if (result.phase === "pending" && result.message) proposalStore.dispatch(proposalId, { type: "WAIT_ERROR", message: result.message });
    } finally { proposalStore.release(proposalId); }
  };
  const blocked = state.phase === "failed" && !record.consumed && !!rows?.some(row => row.estado === "bloqueado");
  const status = proposalStatusView({ phase: state.phase, consumed: record.consumed, active, expired, locked: record.locked, hasFailure: state.phase === "failed", keyMatches: key === originalKey, blocked });
  const ruleMode = ruleListMode({ phase: state.phase, active, keyMatches: key === originalKey, chainMatches: intent.chainId === chain.id, consumed: record.consumed, locked: record.locked, hasRows: rows !== null });
  const sender = PERSONAS.find(item => personaAddress(item.id).toLowerCase() === intent.from.toLowerCase())?.completo ?? listGuests().find(item => item.address.toLowerCase() === intent.from.toLowerCase())?.name ?? (account.toLowerCase() === intent.from.toLowerCase() ? persona?.completo : undefined) ?? "Endereço externo";
  return <section className={`space-y-4 rounded-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4 ${!active && !record.consumed ? "opacity-60" : ""}`}>
    <header className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">{proposalTitle(intent.quantity.toString(), fundLabel(intent.fundIndex))}</h3><Badge variant={status.variant}>{status.label}</Badge></header>
    <div className="flex flex-col gap-3 rounded-sm border border-[var(--border-subtle)] p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1"><p className="text-xs text-[var(--ink-muted)]">Remetente</p><p className="font-semibold">{sender}</p><p className="font-mono text-xs text-[var(--ink-muted)]" title={intent.from}>{abbreviateAddress(intent.from)}</p></div>
      <ArrowRight aria-hidden="true" className="size-5 rotate-90 text-[var(--ink-muted)] sm:rotate-0" />
      <div className="min-w-0 flex-1"><p className="text-xs text-[var(--ink-muted)]">Destinatário</p><p className="font-semibold">{recipient}</p><p className="break-all font-mono text-xs text-[var(--ink-muted)]">{intent.to}</p></div>
    </div>
    <div className="space-y-2"><h4 className="text-sm font-semibold">Prévia do contrato</h4><RuleList rows={rows} loading={ruleMode === "loading"} /></div>
    {!blocked && <div className="flex flex-wrap justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--ink-muted)]"><p>Rede {chain.name} · gás <span className="font-mono">{cost}</span></p>{state.phase === "ready" && state.readyAt !== undefined && !record.consumed && !expired && <p className="font-mono">expira em {formatCountdown(state.readyAt + PROPOSAL_TTL_MS, now)}</p>}</div>}
    {!record.consumed && active && !blocked && <Button className="min-h-11 w-full" disabled={!active || record.locked || key !== originalKey || !canConfirm(state, key, now)} onClick={() => void confirm()}>Confirmar e enviar</Button>}
    <div aria-live="polite" className="text-sm text-[var(--ink-muted)]">
    {record.consumed ? <p>{state.message ?? ({ idle: "Aguardando simulação.", simulating: "Simulando…", ready: "Simulação concluída.", sending: "Enviando…", pending: "Transação pendente.", success: "Transação confirmada.", reverted: "Transação revertida.", failed: "Transferência tentada.", stale: "Proposta desatualizada." }[state.phase])}</p> : !active ? <p>Substituída por uma proposta mais recente.</p> : expired ? <><p>Proposta expirada, peça de novo.</p><Button variant="outline" className="mt-2 min-h-11" onClick={() => setRevision(value => value + 1)}>Atualizar proposta</Button></> : key !== originalKey || state.phase === "stale" ? <p>Proposta desatualizada para a conta ativa.</p> : <p className="flex items-center gap-2">{((state.phase === "idle" && ruleMode === "loading") || state.phase === "simulating" || state.phase === "sending" || state.phase === "pending") && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}{state.message ?? ({ idle: "Aguardando simulação.", simulating: "Simulando…", ready: "Nada é enviado antes da sua confirmação.", sending: "Enviando…", pending: "Transação pendente.", success: "Transação confirmada.", reverted: "Transação revertida.", failed: "Não foi possível verificar.", stale: "Proposta desatualizada." }[state.phase])}</p>}
    </div>
    <TxLinks compact entries={record.entries} />
  </section>;
}
