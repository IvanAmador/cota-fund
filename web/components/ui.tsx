import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function SeloEstado({ estado, children }: { estado: "permitido" | "bloqueado" | "pendente" | "desatualizado"; children: ReactNode }) {
  return (
    <Badge variant={estado}>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        {estado === "permitido" ? <path d="M4 10.5l4 4 8-9" /> : estado === "pendente" ? <><circle cx="10" cy="10" r="7.5" /><path d="M10 5.5V10l3 2" /></> : <><circle cx="10" cy="10" r="7.5" /><path d="M7 7l6 6M13 7l-6 6" /></>}
      </svg>
      {children}
    </Badge>
  );
}

export function Termo({ nome, children }: { nome: string; children: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="cursor-help underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]">{nome}</button>
      </TooltipTrigger>
      <TooltipContent><b>{nome}</b>{" "}{children}</TooltipContent>
    </Tooltip>
  );
}

export function BlocoComoLer({ children }: { children: ReactNode }) {
  return (
    <aside aria-label="Como ler esta tela" className="rounded-md border border-border bg-card px-4 py-3 text-sm">
      <span className="font-medium">Como ler esta tela</span>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </aside>
  );
}

export function Esqueleto() {
  return (
    <Card aria-label="Carregando" aria-busy="true" className="gap-3 rounded-md border-border p-4 shadow-none">
      <Skeleton className="h-4 w-2/5" />
      <Skeleton className="h-10" />
      <Skeleton className="h-20" />
    </Card>
  );
}

export function BannerRede() {
  return (
    <Alert role="status" className="rounded-md border-border bg-card">
      <AlertTitle>Rede instável</AlertTitle>
      <AlertDescription>Não foi possível atualizar os dados do contrato.</AlertDescription>
    </Alert>
  );
}

export function Campo({ label, htmlFor, children, ajuda }: { label: string; htmlFor: string; children: ReactNode; ajuda?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {ajuda && <span className="text-sm text-muted-foreground">{ajuda}</span>}
    </div>
  );
}

export function PreviaDeRegras({ children }: { children: ReactNode }) {
  return (
    <section aria-live="polite" className="rounded-md border border-border bg-card p-4">
      <h2 className="text-lg font-semibold">Prévia do contrato</h2>
      <ul className="mt-3 space-y-2">{children}</ul>
    </section>
  );
}

export function BarraLimite({ valor, limite, descricao }: { valor: number; limite: number; descricao: string }) {
  const pct = limite ? Math.max(0, Math.min(100, valor / limite * 100)) : 0;
  return (
    <>
      <Progress value={pct} role="progressbar" aria-label={descricao} aria-valuenow={valor} aria-valuemax={limite} />
      <table className="sr-only">
        <caption>Valores que descrevem a barra de limite</caption>
        <tbody>
          <tr><td>Uso atual</td><td className="text-right font-mono tabular-nums">{valor}</td></tr>
          <tr><td>Limite</td><td className="text-right font-mono tabular-nums">{limite}</td></tr>
        </tbody>
      </table>
    </>
  );
}

export function LinkExplorador({ href, children }: { href?: string | null; children: ReactNode }) {
  return href ? <a className="text-primary underline underline-offset-4" href={href} target="_blank" rel="noreferrer">{children}</a> : <span className="font-mono">{children}</span>;
}

export function CartaoPersona({ selecionado = false, children }: { selecionado?: boolean; children: ReactNode }) {
  return <article aria-current={selecionado ? "true" : undefined} className={selecionado ? "rounded-md border border-primary bg-card p-4" : "rounded-md border border-border bg-card p-4"}>{children}</article>;
}
