"use client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
const Context = createContext<{ fundIndex: number | undefined; setFundIndex: (value: number | undefined) => void; available: boolean; setAvailable: (value: boolean) => void; request: string | null; ask: (text: string) => void; clearRequest: () => void } | null>(null);
export function AgentProvider({ children }: { children: ReactNode }) {
  const [fundIndex, setFundIndex] = useState<number>();
  const [available, setAvailable] = useState(false);
  const [request, setRequest] = useState<string | null>(null);
  const value = useMemo(() => ({ fundIndex, setFundIndex, available, setAvailable, request, ask: setRequest, clearRequest: () => setRequest(null) }), [fundIndex, available, request]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useAgentContext() { const context = useContext(Context); if (!context) throw new Error("AgentProvider ausente"); return context; }
export function useAgentFund(fundIndex: number | undefined): void {
  const { setFundIndex } = useAgentContext();
  useEffect(() => { setFundIndex(fundIndex); return () => setFundIndex(undefined); }, [fundIndex, setFundIndex]);
}
