import type { ReactNode } from "react";
import { Cabecalho } from "@/components/Cabecalho";

export function Shell({ children }: { children: ReactNode }) {
  return <div className="app"><a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-[var(--surface-raised)] focus:p-3 focus:text-[var(--ink)] focus:outline-2 focus:outline-[var(--focus-ring)]">Ir para o conteúdo</a><Cabecalho /><main id="conteudo" className="main pb-24">{children}<div aria-hidden="true" data-painel-assistente-slot="" /></main></div>;
}
