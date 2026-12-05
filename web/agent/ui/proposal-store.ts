import type { TxEntry } from "@/lib/tx-log";
import { reduceProposal, type ProposalEvent, type ProposalState } from "./proposal-machine";

export type RecordState = { state: ProposalState; entries: TxEntry[]; consumed: boolean; locked: boolean };
export function createProposalStore() {
  const records = new Map<string, RecordState>();
  const listeners = new Set<() => void>();
  const get = (id: string): RecordState => {
    let record = records.get(id);
    if (!record) { record = { state: { phase: "idle" }, entries: [], consumed: false, locked: false }; records.set(id, record); }
    return record;
  };
  const set = (id: string, record: RecordState) => { records.set(id, record); listeners.forEach(listener => listener()); };
  return {
    get,
    matching(id: string) { return Array.from(records.entries()).filter(([key]) => key === id || key.startsWith(`${id}:`)); },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    acquire(id: string) { const record = get(id); if (record.locked || record.consumed) return false; set(id, { ...record, locked: true }); return true; },
    release(id: string) { const record = get(id); set(id, { ...record, locked: false }); },
    expireAll(ids: string[], message: string) {
      for (const [id, record] of records) {
        if (!ids.some(base => id === base || id.startsWith(`${base}:`))) continue;
        if (record.consumed || record.state.sent || !["idle", "simulating", "ready", "failed", "stale"].includes(record.state.phase)) continue;
        set(id, { ...record, state: { ...record.state, phase: "stale", message } });
      }
    },
    consume(id: string, key: string, at: number) {
      const record = get(id);
      if (!record.locked || record.consumed) return false;
      const state = reduceProposal(record.state, { type: "CONFIRM", key, at });
      if (state.phase !== "sending" || !state.sent) return false;
      set(id, { ...record, state, consumed: true }); return true;
    },
    dispatch(id: string, event: ProposalEvent, label?: string) {
      const record = get(id);
      const state = reduceProposal(record.state, event);
      let entries = record.entries;
      if (event.type === "HASH" && state.phase === "pending" && state.hash === event.hash) {
        const old = entries.find(entry => entry.hash === event.hash);
        if (!old) entries = [...entries, { id: event.hash, label: label ?? "Transferir cotas", hash: event.hash, status: "pending" }];
      }
      if (event.type === "RESULT" && state.phase === event.status && state.hash) entries = entries.map(entry => entry.hash === state.hash ? { ...entry, status: event.status } : entry);
      if (event.type === "REFUSED" && state !== record.state && state.phase === "failed" && state.hash) entries = entries.map(entry => entry.hash === state.hash ? { ...entry, status: "reverted" } : entry);
      if (state !== record.state || entries !== record.entries) set(id, { ...record, state, entries });
    },
  };
}
export const proposalStore = createProposalStore();
