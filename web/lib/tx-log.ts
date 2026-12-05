"use client";

import { useCallback, useState } from "react";
import type { Hex } from "viem";

export type TxStatus = "pending" | "success" | "reverted";
export interface TxEntry { id: string; label: string; hash: Hex; status: TxStatus }

const HASH = /^0x[0-9a-fA-F]{64}$/;
export const isTxHash = (value: unknown): value is Hex => typeof value === "string" && HASH.test(value);

/** Lista de transações de uma tela: uma linha (ação, hash, estado) por transação enviada. */
export function useTxLog() {
  const [entries, setEntries] = useState<TxEntry[]>([]);
  const add = useCallback((label: string, hash: unknown, status: TxStatus = "success") => {
    if (!isTxHash(hash)) return;
    setEntries((current) => {
      const existing = current.findIndex((entry) => entry.hash.toLowerCase() === hash.toLowerCase());
      if (existing >= 0) return current.map((entry, index) => (index === existing ? { ...entry, label, status } : entry));
      return [...current, { id: `${hash}-${current.length}`, label, hash, status }];
    });
  }, []);
  const addMany = useCallback((label: string, hashes: readonly unknown[] | undefined, status: TxStatus = "success") => {
    hashes?.forEach((hash, index) => add(hashes.length > 1 ? `${label} ${index + 1}` : label, hash, status));
  }, [add]);
  const clear = useCallback(() => setEntries([]), []);
  return { entries, add, addMany, clear };
}
