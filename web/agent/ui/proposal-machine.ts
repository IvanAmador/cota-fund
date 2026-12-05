import type { Address, Hex } from "viem";
import type { TransferIntent } from "@/agent/guards/intent";
export const PROPOSAL_TTL_MS = 60_000;
export type ProposalState = { phase: "idle" | "simulating" | "ready" | "sending" | "pending" | "success" | "reverted" | "failed" | "stale"; key?: string; readyAt?: number; hash?: Hex; message?: string; sent?: boolean };
export type ProposalEvent = { type: "SIMULATE"; key: string } | { type: "SIMULATE_OK"; key: string; at: number } | { type: "SIMULATE_FAIL"; key: string; message: string } | { type: "CONTEXT"; key: string } | { type: "CONFIRM"; key: string; at: number } | { type: "HASH"; hash: Hex } | { type: "RESULT"; status: "success" | "reverted" } | { type: "ERROR"; message: string } | { type: "WAIT_ERROR"; message: string } | { type: "EXPIRE"; message: string } | { type: "SKIP"; message: string } | { type: "REFUSED"; message: string };
export function proposalKey(i: TransferIntent, account: Address): string { return `${i.chainId}:${i.fundIndex}:${account.toLowerCase()}:${i.to.toLowerCase()}:${i.quantity}`; }
export const canConfirm = (s: ProposalState, key: string, now: number): boolean => !s.sent && s.phase === "ready" && s.key === key && s.readyAt !== undefined && now >= s.readyAt && now - s.readyAt <= PROPOSAL_TTL_MS;
export function reduceProposal(s: ProposalState, e: ProposalEvent, ttlMs = PROPOSAL_TTL_MS): ProposalState {
  if (s.phase === "success" || s.phase === "reverted") return s;
  if (s.sent && !["HASH", "RESULT", "WAIT_ERROR", "ERROR", "REFUSED"].includes(e.type)) return s;
  switch (e.type) {
    case "SKIP": return !s.sent && ["idle", "simulating", "ready"].includes(s.phase) ? { ...s, phase: "success", message: e.message } : s;
    case "REFUSED": return s.sent && (s.phase === "sending" || s.phase === "pending") ? { ...s, phase: "failed", message: e.message } : s;
    case "SIMULATE": return ["sending", "pending", "success", "reverted"].includes(s.phase) ? s : { phase: "simulating", key: e.key };
    case "SIMULATE_OK": return s.phase === "simulating" && s.key === e.key ? { phase: "ready", key: e.key, readyAt: e.at } : s;
    case "SIMULATE_FAIL": return s.phase === "simulating" && s.key === e.key ? { phase: "failed", key: e.key, message: e.message } : s;
    case "CONTEXT": return s.key && s.key !== e.key && ["ready", "simulating", "failed"].includes(s.phase) ? { phase: "stale", key: s.key } : s;
    case "CONFIRM": return s.phase === "ready" && s.key === e.key && s.readyAt !== undefined && e.at >= s.readyAt && e.at - s.readyAt <= ttlMs ? { ...s, phase: "sending", sent: true } : s;
    case "HASH": return s.phase === "sending" || s.phase === "pending" ? { ...s, phase: "pending", hash: e.hash } : s;
    case "RESULT": return s.phase === "sending" || s.phase === "pending" ? { ...s, phase: e.status } : s;
    case "ERROR": return s.phase === "pending" || (s.sent && s.phase === "failed") ? s : { ...s, phase: "failed", message: e.message };
    case "WAIT_ERROR": return s.sent && s.phase === "pending" ? { ...s, message: e.message } : s;
    case "EXPIRE": return s.phase === "ready" ? { ...s, phase: "stale", message: e.message } : s;
  }
}
