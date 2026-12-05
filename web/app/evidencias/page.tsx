import { readFile } from "node:fs/promises";
import path from "node:path";
import { Shell } from "@/components/Shell";
import { BlocoComoLer, Termo } from "@/components/ui";
import { Card } from "@/components/ui/card";
import { HOME_CONTRACTS } from "@/lib/home-contracts";
import { moduleContracts } from "@/lib/evidence";
import { fundLabel } from "@/lib/funds";
import { deployment } from "@/lib/generated/deployment";
import { parseTestResults } from "@/lib/test-results";
import { explorerAddress } from "@/lib/chain";
import { EvidenceTimeline } from "./timeline";

async function testResults() {
  try {
    const file = path.resolve(process.cwd(), "..", "Docs", "test-results.md");
    return parseTestResults(await readFile(file, "utf8"));
  } catch {
    return { standard: "indisponível", fork: "indisponível" };
  }
}

function ContractAddress({ label, address }: { label: string; address: string }) {
  const href = explorerAddress(address);
  return <div className="min-w-0 space-y-1"><dt className="text-muted-foreground">{label}</dt><dd className="m-0 break-all font-mono text-xs">{href ? <a className="text-primary underline underline-offset-4" href={href} target="_blank" rel="noreferrer">{address}</a> : address}</dd></div>;
}

export default async function Evidencias() {
  const results = await testResults();
  const modules = moduleContracts(deployment, fundLabel);
  return <Shell>
    <div className="space-y-1"><span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Prova na rede · dados fictícios, rede de teste</span><h1 className="text-2xl font-semibold">Evidências</h1></div>
    <BlocoComoLer>As ações e recusas aparecem em português, na ordem em que foram registradas. Cada item preserva o evento, o dado do contrato e o link da transação.</BlocoComoLer>
    <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="order-2 min-w-0 lg:order-1" data-tour="evidence-list"><EvidenceTimeline /></div>
      <div className="order-1 flex min-w-0 flex-col gap-5 lg:order-2">
        <Card className="min-w-0 gap-3 rounded-md border-[var(--border-subtle)] p-5 shadow-none" role="region" aria-labelledby="test-results-title">
          <h2 className="text-base font-semibold" id="test-results-title">Resultados dos testes</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm"><dt className="text-muted-foreground">Perfil padrão</dt><dd className="text-right font-mono tabular-nums">{results.standard === "indisponível" ? results.standard : `${results.standard} testes passam`}</dd><dt className="text-muted-foreground">Perfil fork</dt><dd className="text-right font-mono tabular-nums">{results.fork === "indisponível" ? results.fork : `${results.fork} testes passam`}</dd></dl>
          <a className="text-xs text-primary underline" href="https://github.com/IvanAmador/cota-fund/blob/main/Docs/test-results.md" target="_blank" rel="noreferrer">Resultados completos no GitHub</a><span className="text-xs text-muted-foreground">O link abre quando o repositório for público.</span>
        </Card>
        <Card className="min-w-0 gap-3 rounded-md border-[var(--border-subtle)] p-5 shadow-none" role="region" aria-labelledby="contracts-title">
          <h2 className="text-base font-semibold" id="contracts-title">Contratos {deploymentChainName()}</h2>
          <dl className="space-y-3 text-sm">{HOME_CONTRACTS.map((contract) => <ContractAddress key={contract.address} label={contract.name} address={contract.address} />)}</dl>
          <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">Módulos dos fundos ({modules.length})</summary><dl className="space-y-3 text-sm">{modules.map((contract) => <ContractAddress key={contract.address} label={contract.name} address={contract.address} />)}</dl></details>
        </Card>
        <Card className="min-w-0 gap-3 rounded-md border-[var(--border-subtle)] p-5 shadow-none" role="region" aria-labelledby="proof-title">
          <h2 className="text-base font-semibold" id="proof-title">Sobre a prova</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">Bloqueios e liquidações são <Termo nome="eventos">Registros permanentes gravados pelos contratos quando uma ação acontece.</Termo>. O <Termo nome="NAV">Valor por cota calculado a partir dos ativos do fundo.</Termo> usado na liquidação informa se veio dos <Termo nome="feeds Chainlink">Fontes públicas de preços consultadas pelos contratos na rede.</Termo> ou do <Termo nome="fallback assinado">NAV de reserva assinado pelo emissor, usado quando o feed principal não está disponível.</Termo>.</p>
        </Card>
      </div>
    </div>
  </Shell>;
}

function deploymentChainName() {
  return process.env.NEXT_PUBLIC_CHAIN_ID === "31337" || !process.env.NEXT_PUBLIC_CHAIN_ID ? "no Anvil" : "na rede de teste";
}
