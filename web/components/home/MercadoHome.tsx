"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { carregarMercado, proximoEstado, type EstadoHome } from "@/lib/home-market";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const Context = createContext<{ estado: EstadoHome; recarregar: () => void } | null>(null);

export function MercadoHomeProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoHome>({ fase: "carregando" });
  const ativo = useRef(false);
  const recarregar = useCallback(() => {
    setEstado(anterior => proximoEstado(anterior, { tipo: "inicio" }));
    void carregarMercado().then(
      dados => { if (ativo.current) setEstado(anterior => proximoEstado(anterior, { tipo: "ok", dados })); },
      () => { if (ativo.current) setEstado(anterior => proximoEstado(anterior, { tipo: "falha" })); },
    );
  }, []);
  useEffect(() => { ativo.current = true; recarregar(); return () => { ativo.current = false; }; }, [recarregar]);
  return <Context.Provider value={{ estado, recarregar }}>{children}</Context.Provider>;
}

export function useMercadoHome() {
  const contexto = useContext(Context);
  if (!contexto) throw new Error("MercadoHomeProvider ausente");
  return contexto;
}

export function hora(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export function EstadoMercado() {
  const { estado, recarregar } = useMercadoHome();
  if (estado.fase === "carregando" && !estado.dados) return <div className="space-y-3" aria-label="Carregando dados"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>;
  if (estado.fase === "erro") return <div role="alert" className="flex flex-wrap items-center gap-3 text-sm"><span>Não foi possível consultar a rede.</span><Button variant="outline" onClick={recarregar}>Tentar de novo</Button></div>;
  if (!estado.dados) return null;
  return <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
    <span>{estado.fase === "desatualizado" ? `Última atualização falhou. Dados de ${hora(estado.dados.lidoEm)}.` : `Lido às ${hora(estado.dados.lidoEm)}`}</span>
    <Button variant="outline" disabled={estado.fase === "carregando"} onClick={recarregar}>{estado.fase === "carregando" ? "Atualizando…" : "Atualizar"}</Button>
  </div>;
}
