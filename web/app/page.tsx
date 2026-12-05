import Link from "next/link";
import { Shell } from "@/components/Shell";
import { AoVivo } from "@/components/home/AoVivo";
import { BotaoRoteiro } from "@/components/home/BotaoRoteiro";
import { ExemploConversa } from "@/components/home/ExemploConversa";
import { FaixaCiclo } from "@/components/home/FaixaCiclo";
import { FaixaFundos } from "@/components/home/FaixaFundos";
import { FaixaPrecos } from "@/components/home/FaixaPrecos";
import { FaixaRede } from "@/components/home/FaixaRede";
import { MercadoHomeProvider } from "@/components/home/MercadoHome";
import { Button } from "@/components/ui/button";

export default function Entrada() {
  return <Shell><MercadoHomeProvider>
    <section className="grid min-w-0 items-center gap-10 py-12 lg:grid-cols-2 lg:gap-14 lg:py-16">
      <div className="flex min-w-0 flex-col items-start gap-6">
        <span className="text-xs font-semibold uppercase tracking-widest text-primary">Emissão e negociação de fundos tokenizados</span>
        <h1 className="text-balance text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">As regras ficam na própria cota.</h1>
        <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">A transferência só passa se puder, venha ela do site, de um script ou de um agente de IA. Quando não passa, você vê o motivo e o que fazer.</p>
        <div className="flex flex-wrap gap-3"><BotaoRoteiro /><Button size="lg" variant="outline" asChild><Link href="/entrar">Explorar livremente</Link></Button></div>
        <span className="text-sm text-muted-foreground">Você não precisa de cadastro nem de carteira instalada.</span>
      </div>
      <div className="min-w-0"><AoVivo /></div>
    </section>
    <FaixaFundos />
    <FaixaCiclo />
    <FaixaPrecos />
    <FaixaRede />
    <section className="grid min-w-0 items-center gap-8 border-t border-border py-12 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4"><h2 className="text-balance text-2xl font-semibold">Um assistente de IA sujeito à mesma regra</h2>
        <p className="text-muted-foreground">Ele consulta dados, responde sobre o projeto citando as fontes e propõe transferências e ofertas no mercado. Cada passo na rede espera o seu clique, e ele não assina nem envia nada.</p>
        <p className="rounded-lg bg-accent p-4">O agente pode errar, mas o contrato recusa qualquer transferência que as regras proíbam.</p>
      </div><ExemploConversa />
    </section>
    <section className="my-4 flex flex-wrap items-center justify-between gap-6 rounded-xl border border-border bg-card p-6 sm:p-8">
      <div className="min-w-0 flex-[1_1_360px]"><h2 className="mb-2 text-balance text-2xl font-semibold">Tente passar por cima do site</h2><p className="text-muted-foreground">Envie a chamada direto ao contrato. Se a regra proibir a transferência, a rede recusa.</p></div>
      <Button variant="outline" size="lg" asChild><Link href="/burlar">Tentar burlar a regra</Link></Button>
    </section>
    <section className="border-t border-border py-12"><h2 className="mb-4 text-2xl font-semibold">Regras e privacidade</h2><p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">A pausa do fundo é verificada primeiro. Em seguida, a prévia verifica aprovação das carteiras; jurisdição permitida (Brasil e Portugal na configuração inicial); carência de 3 minutos; concentração por carteira (50% no CBC e ETHS, 10% no BTCC); e congelamento. O emissor pode alterar as regras.</p><p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">Nenhum dado pessoal vai para a blockchain: só o endereço, se está aprovado e o código da jurisdição.</p></section>
    <section className="border-t border-border py-12"><h2 className="mb-4 text-balance text-xl font-semibold">Limites deste protótipo</h2>
      <ul className="max-w-3xl list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
        <li>A rede é de teste e os dados são fictícios. Aprovar uma carteira não é KYC.</li><li>O dono do fundo pode pausar o fundo, alterar as regras e forçar transferências para um destinatário aprovado.</li><li>Não há resgate de cotas. As posições são simuladas e a atestação não prova lastro.</li><li>O NAV de reserva é assinado por um único signatário.</li>
      </ul>
    </section>
  </MercadoHomeProvider></Shell>;
}
