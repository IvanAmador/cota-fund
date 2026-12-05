import Link from "next/link";
import { TermoNav } from "@/components/home/TermoNav";

const passos = [
  { titulo: "Emitir", href: "/emissor", texto: "Crie um fundo completo em uma transação e defina quem pode ter cotas." },
  { titulo: "Subscrever", href: "/subscrever", texto: "Compre cotas novas ao valor calculado a partir de preços Chainlink." },
  { titulo: "Negociar", href: "/mercado", texto: null },
  { titulo: "Auditar", href: "/evidencias", texto: "Linha do tempo em português, com o evento e o link de cada transação." },
];

export function FaixaCiclo() {
  return <section id="testar" className="space-y-6 border-t border-border py-12">
    <div><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-primary">O que você pode testar</p><h2 className="text-2xl font-semibold tracking-tight">Da emissão às evidências</h2></div>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{passos.map((passo, i) => <article key={passo.titulo} className="min-w-0 rounded-xl border border-border bg-card p-5"><span className="text-xs font-semibold tabular-nums text-muted-foreground">0{i + 1}</span><h3 className="mt-3 text-lg font-semibold"><Link className="text-primary underline-offset-4 hover:underline" href={passo.href}>{passo.titulo} →</Link></h3><p className="mt-2 text-sm leading-relaxed text-muted-foreground">{passo.texto ?? <>Preço dentro de uma faixa sobre o <TermoNav />, com custos visíveis antes.</>}</p></article>)}</div>
    <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm font-semibold text-primary">{[["Criar um investidor", "/entrar"], ["Transferir com prévia", "/transferir"], ["Agir como emissor", "/emissor"]].map(([nome, href]) => <Link key={href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline" href={href}>{nome} →</Link>)}</div>
  </section>;
}
