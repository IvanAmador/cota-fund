import type { Address, Hex } from "viem";
import type { TransferIntent } from "@/agent/guards/intent";
import { canConfirm, proposalKey, reduceProposal, type ProposalState } from "./proposal-machine";
export interface FlowDeps<I extends { from: Address } = TransferIntent> { currentKey(): string; revalidate(i: I): Promise<{ ok: true } | { ok: false; message: string }>; simulate(i: I): Promise<{ ok: true } | { ok: false; message: string }>; send(i: I, observe: (hash: Hex, s: "pending" | "success" | "reverted") => void): Promise<void>; now(): number; onSending?(key: string, at: number): boolean }
export function createConfirmFlow(deps: FlowDeps<TransferIntent>): { confirm(i: TransferIntent, state: ProposalState): Promise<ProposalState> };
export function createConfirmFlow<I extends { from: Address }>(deps: FlowDeps<I>, keyOf: (i: I) => string): { confirm(i: I, state: ProposalState): Promise<ProposalState> };
export function createConfirmFlow<I extends { from: Address }>(deps: FlowDeps<I>, keyOf?: (i: I) => string): { confirm(i: I, state: ProposalState): Promise<ProposalState> } {
  let locked = false;
  return { async confirm(i, state) {
    // A sobrecarga sem keyOf aceita apenas TransferIntent.
    const key = keyOf ? keyOf(i) : proposalKey(i as unknown as TransferIntent, i.from);
    if (locked || !canConfirm(state, key, deps.now())) return state;
    if (deps.currentKey() !== key) return { ...state, phase: "stale" };
    locked = true;
    let result = state;
    try {
      for (const check of [deps.revalidate, deps.simulate]) {
        const checked = await check(i);
        if (deps.currentKey() !== key) return { ...result, phase: "stale" };
        if (!canConfirm(state, key, deps.now())) return { ...result, phase: "stale", message: "Proposta expirada, peça de novo." };
        if (!checked.ok) return { ...result, phase: "failed", message: checked.message };
      }
      if (deps.currentKey() !== key) return { ...result, phase: "stale" };
      const at = deps.now();
      result = reduceProposal(result, { type: "CONFIRM", key, at });
      if (result.phase !== "sending") return { ...state, phase: "stale", message: "Proposta expirada, peça de novo." };
      if (deps.onSending && !deps.onSending(key, at)) return { ...state, phase: "stale" };
      await deps.send(i, (hash, status) => { result = reduceProposal(result, { type: "HASH", hash }); if (status !== "pending") result = reduceProposal(result, { type: "RESULT", status }); });
      return result;
    } catch {
      if (result.phase === "pending") return reduceProposal(result, { type: "WAIT_ERROR", message: "Transação enviada; não foi possível confirmar o resultado. Confira no explorador." });
      return reduceProposal(result, { type: "ERROR", message: "Não foi possível verificar ou enviar a transferência." });
    }
    finally { locked = false; }
  } };
}
