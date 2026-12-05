"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { lerMoeda, salvarMoeda, type Moeda } from "./preferencia";
import type { Cotacao } from "./types";
const indisponivel: Cotacao = { estado: "indisponivel" };
const Context = createContext<{ cotacao: Cotacao; taxaE6: bigint | null; moeda: Moeda; setMoeda(m: Moeda): void } | null>(null);
function validar(value: unknown): Cotacao {
  if (!value || typeof value !== "object") return indisponivel;
  const v = value as Record<string, unknown>;
  if ((v.estado !== "atual" && v.estado !== "desatualizado") || typeof v.taxaE6 !== "string" || !/^\d+$/.test(v.taxaE6) || typeof v.fonteTs !== "number" || !Number.isSafeInteger(v.fonteTs) || v.fonteTs < 0 || typeof v.obtidoEm !== "number" || !Number.isSafeInteger(v.obtidoEm) || v.obtidoEm < 0) return indisponivel;
  const taxa = BigInt(v.taxaE6);
  if (taxa < 500_000n || taxa > 100_000_000n) return indisponivel;
  return { estado: v.estado, taxaE6: v.taxaE6, fonteTs: v.fonteTs, obtidoEm: v.obtidoEm };
}
export function CambioProvider({ children }: { children: React.ReactNode }) {
  const [moeda, mudarMoeda] = useState<Moeda>("tUSD");
  const [cotacao, setCotacao] = useState<Cotacao>(indisponivel);
  const setMoeda = useCallback((m: Moeda) => { mudarMoeda(m); salvarMoeda(m); }, []);
  useEffect(() => {
    mudarMoeda(lerMoeda());
    let ativo = true;
    const atualizar = async () => { try { const r = await fetch("/api/cambio", { cache: "no-store" }); const v = r.ok ? validar(await r.json()) : indisponivel; if (ativo) setCotacao(v); } catch { if (ativo) setCotacao(indisponivel); } };
    const storage = (e: StorageEvent) => { if (e.key === "d9-moeda" || e.key === null) mudarMoeda(lerMoeda()); };
    const visibilidade = () => { if (document.visibilityState === "visible") void atualizar(); };
    void atualizar(); const timer = setInterval(atualizar, 300_000);
    window.addEventListener("storage", storage); document.addEventListener("visibilitychange", visibilidade);
    return () => { ativo = false; clearInterval(timer); window.removeEventListener("storage", storage); document.removeEventListener("visibilitychange", visibilidade); };
  }, []);
  const taxaE6 = cotacao.estado === "indisponivel" ? null : BigInt(cotacao.taxaE6);
  const value = useMemo(() => ({ cotacao, taxaE6, moeda, setMoeda }), [cotacao, taxaE6, moeda, setMoeda]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useCambio() { const value = useContext(Context); if (!value) throw new Error("CambioProvider ausente"); return value; }

