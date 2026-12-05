import { CambioProvider } from "@/lib/cambio/context";
import { AgentProvider } from "@/agent/ui/AgentProvider";
import { AgentWidget } from "@/agent/ui/AgentWidget";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../styles/globals.css";
import { SessionProvider } from "@/lib/session";
import { RoteiroProvider } from "@/lib/roteiro";
import { TooltipProvider } from "@/components/ui/tooltip";

export const metadata: Metadata = {
  title: "CotaFund — As regras ficam na própria cota",
  description: "Cota fictícia de fundo com regras de transferência aplicadas pelo contrato. Testnet, dados fictícios.",
  icons: { icon: "/icons/marca/cotafund.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" data-theme="dark" className="dark">
      <body><CambioProvider><SessionProvider><TooltipProvider><AgentProvider><RoteiroProvider>{children}<AgentWidget /></RoteiroProvider></AgentProvider></TooltipProvider></SessionProvider></CambioProvider></body>
    </html>
  );
}
