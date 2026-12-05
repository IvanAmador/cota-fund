"use client";
import { ApoioReais, Valor } from "@/components/Valor";
import { IconeFundo } from "@/components/IconeFundo";

import { useAgentFund } from "@/agent/ui/AgentProvider";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createWalletClient, type Abi, type Hex } from "viem";
import { Shell } from "@/components/Shell";
import { useSession } from "@/lib/session";
import { personaAccount } from "@/lib/personas";
import { chain, walletTransport } from "@/lib/chain";
import { contractAddress, fundAddress, fundNavAddress, publicClient } from "@/lib/contracts/clients";
import { AttestationAbi, FundNavReadAbi, FundReadAbi, IdentityRegistryAbi, MockUSDAbi, NavReadAbi, SubscriptionAbi } from "@/lib/contracts/f5-abi";
import { FundTokenAbi } from "@/lib/generated/abis";
import { calculateSubscription, formatUsd6, subscriptionMaxPayment, type SubscribeCalculation } from "@/lib/subscribe-view";
import { explain } from "@/lib/explain";
import { translateContractError } from "@/lib/revert-translation";
import { FUNDS } from "@/lib/funds";
import { NavEvidencia } from "@/components/NavEvidencia";
import { useFundCatalog } from "@/lib/fund-catalog";
import { renewSimulatedFeedsIfStale } from "@/lib/auto-renew";
import { useTxLog } from "@/lib/tx-log";
import { reportTour, tourStep } from "@/lib/roteiro-eventos";
import { TxLinks } from "@/components/TxLinks";
import { BlocoComoLer, SeloEstado, Termo } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { defaultFund } from "@/lib/subscribe-default";
import { feedDetails, formatAge } from "@/lib/nav-evidence";
import { Icone } from "@/components/Icone";
import { lembrarCesta } from "@/lib/cestas";

interface Snapshot {
  balance: bigint;
  nav: bigint;
  navTs: bigint;
  navFresh: boolean;
  source: number;
  supply: bigint;
  authorized: bigint;
  weightsBps: number[];
  feeds: string[];
  plUsd6: bigint;
  attested: bigint;
  validUntil: bigint;
  attestationValid: boolean;
  approved: boolean;
  now: bigint;
}

const usd = contractAddress("usd");
const EMPTY: Snapshot = { balance: 0n, nav: 0n, navTs: 0n, navFresh: false, source: 0, supply: 0n, authorized: 0n, weightsBps: [], feeds: [], plUsd6: 0n, attested: 0n, validUntil: 0n, attestationValid: false, approved: false, now: 0n };

export default function Subscrever() {
  const { persona } = useSession();
  const catalog = useFundCatalog();
  const funds = catalog.data ?? FUNDS;
  const [fund, setFund] = useState(0);
  const chosenFund = useRef(false);
  const requestId = useRef(0);
  useAgentFund(fund);
  const [qtyText, setQtyText] = useState("50");
  // Roteiro guiado: fundo e quantidade chegam pela sessão (no montar e a cada passo, pelo evento d9-guided).
  useEffect(() => {
    function applyGuided() {
      if (sessionStorage.getItem("d9-guided-route") !== "/subscrever") return;
      const guidedFund = Number(sessionStorage.getItem("d9-guided-fund") ?? "NaN");
      const amount = sessionStorage.getItem("d9-guided-amount");
      if (!Number.isInteger(guidedFund) && !amount) return;
      if (Number.isInteger(guidedFund)) { chosenFund.current = true; setFund(guidedFund); }
      if (amount === "one") setQtyText("1");
      // As chaves ficam enquanto o passo do roteiro estiver ativo: recarregar a página preenche de novo.
    }
    applyGuided();
    window.addEventListener("d9-guided", applyGuided);
    return () => window.removeEventListener("d9-guided", applyGuided);
  }, []);
  useEffect(() => {
    let active = true;
    const client = publicClient();
    void Promise.all(funds.map(async (item) => {
      const [supply, authorized] = await Promise.all([
        client.readContract({ address: fundAddress(item.index), abi: FundReadAbi, functionName: "totalSupply" }),
        client.readContract({ address: fundNavAddress(item.index), abi: FundNavReadAbi, functionName: "authorizedShares" }),
      ]);
      return { index: item.index, supply, authorized };
    })).then((items) => { if (active && !chosenFund.current) { chosenFund.current = true; setFund(defaultFund(items)); } }).catch(() => {});
    return () => { active = false; };
  }, [funds]);
  const [snapshot, setSnapshot] = useState(EMPTY);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const txLog = useTxLog();
  useEffect(() => { if (!busy) { setMessage(""); txLog.clear(); } }, [persona, fund]);
  const personaNow = useRef(persona);
  personaNow.current = persona;
  /** Se a persona mudou durante o envio, o resultado da anterior não fica na tela. */
  function finish(sentBy: typeof persona) {
    setBusy("");
    if (personaNow.current !== sentBy) { setMessage(""); txLog.clear(); }
  }
  const [networkError, setNetworkError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [previewFailure, setPreviewFailure] = useState<{ code: number; data: bigint } | undefined>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);
  const token = fundAddress(fund);
  const subscription = contractAddress(`fund${fund}_subscription`);
  const attestation = contractAddress(`fund${fund}_attestation`);
  const account = personaAccount(persona);
  const qty = /^\d+$/.test(qtyText) ? BigInt(qtyText || "0") : 0n;

  const reload = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setNetworkError("");
    try {
      const client = publicClient();
      const fundNav = fundNavAddress(fund);
      const [balance, navData, supply, maxValue, validUntil, attestationValid, approved, block, authorized, assets, plUsd6] = await Promise.all([
        client.readContract({ address: usd, abi: MockUSDAbi, functionName: "balanceOf", args: [account.address] }),
        client.readContract({ address: contractAddress(`fund${fund}_router`), abi: NavReadAbi, functionName: "navWithSource" }),
        client.readContract({ address: token, abi: FundReadAbi, functionName: "totalSupply" }),
        client.readContract({ address: attestation, abi: AttestationAbi, functionName: "maxValueUsd6" }),
        client.readContract({ address: attestation, abi: AttestationAbi, functionName: "validUntil" }),
        client.readContract({ address: attestation, abi: AttestationAbi, functionName: "valid" }),
        client.readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isApproved", args: [account.address] }),
        client.getBlock(),
        client.readContract({ address: fundNav, abi: FundNavReadAbi, functionName: "authorizedShares" }),
        client.readContract({ address: fundNav, abi: FundNavReadAbi, functionName: "assets" }),
        client.readContract({ address: fundNav, abi: FundNavReadAbi, functionName: "plUsd6" }),
      ]);
      if (request !== requestId.current) return;
      lembrarCesta(fund, assets.map((asset) => asset.feed));
      setSnapshot({ balance, nav: navData[0], navTs: navData[1], navFresh: navData[2], source: navData[3], supply, authorized, weightsBps: assets.map((asset) => asset.weightBps), feeds: assets.map((asset) => asset.feed), plUsd6, attested: maxValue, validUntil, attestationValid, approved, now: block.timestamp });
    } catch (error) {
      if (request !== requestId.current) return;
      setNetworkError(error instanceof Error ? error.message : "Não foi possível ler os contratos.");
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [account.address, attestation, fund, token]);

  useEffect(() => { void renewSimulatedFeedsIfStale().then(() => reload()); }, [reload]);

  useEffect(() => {
    if (qty <= 0n) {
      setPreviewFailure(undefined);
      setPreviewLoading(false);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    setPreviewError("");
    publicClient().readContract({
      address: token,
      abi: FundReadAbi,
      functionName: "preview",
      args: ["0x0000000000000000000000000000000000000000", account.address, qty],
    }).then((failures) => {
      if (!active) return;
      const failure = failures[0];
      setPreviewFailure(failure ? { code: Number(failure.code), data: failure.data } : undefined);
    }).catch((error: unknown) => {
      if (!active) return;
      setPreviewError(error instanceof Error ? error.message : "Não foi possível consultar a prévia de compliance.");
    }).finally(() => {
      if (active) setPreviewLoading(false);
    });
    return () => { active = false; };
  }, [account.address, previewRetry, qty, token]);

  const calculation: SubscribeCalculation = useMemo(() => calculateSubscription({
    qty, usdBalance: snapshot.balance, navUsd6: snapshot.nav, navFresh: snapshot.navFresh, navSource: snapshot.source,
    navTs: snapshot.navTs, now: snapshot.now, attestedMaxUsd6: snapshot.attested,
    attestationValid: snapshot.attestationValid, validUntil: snapshot.validUntil,
    supply: snapshot.supply, authorizedShares: snapshot.authorized, weightsBps: snapshot.weightsBps,
    approved: snapshot.approved, complianceFailure: previewFailure,
  }), [qty, snapshot, previewFailure]);

  async function waitFor(label: string, hash: Hex) {
    txLog.add(label, hash, "pending");
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    txLog.add(label, hash, receipt.status === "success" ? "success" : "reverted");
    if (receipt.status !== "success") throw new Error("A transação foi revertida.");
    await reload();
  }

  async function faucet() {
    setBusy("faucet"); setMessage(""); txLog.clear();
    try {
      const wallet = createWalletClient({ account, chain, transport: walletTransport() });
      const hash = await wallet.writeContract({ address: usd, abi: MockUSDAbi, functionName: "faucet" });
      setMessage("Solicitação enviada. Aguardando confirmação…");
      await waitFor("Depósito de tUSD", hash);
      setMessage("Depósito confirmado. tUSD creditado na carteira.");
    } catch (error) {
      setMessage(contractError(error, [MockUSDAbi]));
    } finally { finish(persona); }
  }

  async function subscribe() {
    if (calculation.block) return;
    const step = tourStep();
    setBusy("approve"); setMessage(""); txLog.clear();
    try {
      const wallet = createWalletClient({ account, chain, transport: walletTransport() });
      // Tolerância de 0,5%: o NAV do Chainlink pode subir entre a leitura e a transação. O contrato cobra o
      // valor real ao NAV do bloco; o limite só evita pagar mais que isso (PriceAboveLimit).
      const maxPayment = subscriptionMaxPayment(calculation.paymentUsd6);
      const approval = await wallet.writeContract({ address: usd, abi: MockUSDAbi, functionName: "approve", args: [subscription, maxPayment] });
      setMessage("Autorizando…"); await waitFor("Autorizar tUSD", approval);
      setBusy("subscribe"); setMessage("Enviando…");
      const hash = await wallet.writeContract({ address: subscription, abi: SubscriptionAbi, functionName: "subscribeWithLimit", args: [qty, maxPayment, BigInt(Math.floor(Date.now() / 1000) + 600)] });
      await waitFor("Subscrever cotas", hash);
      setMessage("Subscrição confirmada. Saldos atualizados.");
      reportTour({ step, name: "subscribed", fund });
    } catch (error) {
      const text = contractError(error, [FundTokenAbi, SubscriptionAbi, MockUSDAbi, AttestationAbi]);
      setMessage(text);
      reportTour({ step, name: "failed", message: text });
    } finally { finish(persona); }
  }

  const blockDescription = blockText(calculation.block, snapshot, calculation);
  const visibleNetworkError = networkError || previewError;

  return <Shell>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <span className="text-sm text-muted-foreground">Compra de cotas novas direto do fundo</span>
        <h1 className="text-2xl font-semibold">Subscrever cotas</h1>
      </div>
      <div className="flex flex-wrap items-center gap-3"><NavEvidencia fund={fund} persona={persona} />
      <SeloEstado estado={snapshot.source === 1 && snapshot.navFresh ? "permitido" : snapshot.source === 2 && snapshot.navFresh ? "pendente" : "desatualizado"}>
        {loading ? "Lendo NAV…" : navLabel(snapshot.source, snapshot.navFresh, snapshot.navTs, snapshot.now)}
      </SeloEstado></div>
    </div>
    <BlocoComoLer>Subscrever é comprar cotas novas diretamente do fundo. O preço é o NAV atual (o valor inicial da cota enquanto não existe nenhuma) e a emissão respeita as cotas autorizadas e o teto da atestação. O dinheiro entra no caixa do fundo e é aplicado nos percentuais-alvo, sem mudar o NAV. Cotas só podem ser emitidas com NAV Chainlink fresco. Exposição simulada, sem resgate.</BlocoComoLer>
    {visibleNetworkError && <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" role="alert"><p className="text-sm text-perda">Erro de rede: {visibleNetworkError}</p><Button variant="outline" onClick={() => { setPreviewRetry((value) => value + 1); void reload(); }}>Tentar novamente</Button></section>}
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
      <section className="flex min-w-0 flex-col gap-4 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="subscription-form">
        <h2 className="text-base font-semibold" id="subscription-form">Nova subscrição</h2>
        <div className="flex min-w-0 flex-col gap-2"><Label htmlFor="subscribe-fund">Fundo</Label><IconeFundo fundo={fund} /><select className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id="subscribe-fund" disabled={Boolean(busy)} value={fund} onChange={(event) => { chosenFund.current = true; setFund(Number(event.target.value)); }}>{funds.map((item) => <option key={item.index} value={item.index}>{item.symbol} · {item.name}</option>)}</select></div>
        <div className="flex min-w-0 flex-col gap-2"><Label htmlFor="qty">Quantidade inteira de cotas</Label><Input className="h-11 text-right font-mono tabular-nums" id="qty" inputMode="numeric" value={qtyText} onChange={(event) => setQtyText(event.target.value)} aria-invalid={qty <= 0} /><span className="text-sm text-muted-foreground">Pagamento em tUSD ao NAV atual.</span></div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm"><span className="text-muted-foreground">Saldo em tUSD</span><span className="text-right font-mono tabular-nums" data-testid="subscribe-balance">{loading ? "Carregando…" : networkError ? "Indisponível" : <Valor inline tipo="consulta" usd6={snapshot.balance} tusd={formatUsd6(snapshot.balance)} />}</span></div>
        <div className="rounded-md border border-primary bg-background p-4" data-testid="order-value"><p className="text-sm text-muted-foreground">Valor da ordem</p><div className="font-mono text-3xl font-semibold tabular-nums">{loading ? "Carregando…" : networkError ? "Indisponível" : <Valor tipo="transacao" usd6={calculation.paymentUsd6} tusd={formatUsd6(calculation.paymentUsd6)} />}</div></div>
        <div role="status" aria-live="polite"><SeloEstado estado={visibleNetworkError ? "desatualizado" : loading || previewLoading ? "pendente" : calculation.block ? "bloqueado" : "permitido"}>{visibleNetworkError ? "Indisponível" : loading || previewLoading ? "Carregando" : calculation.block ? "Bloqueado" : "Permitido"}</SeloEstado><p className="mt-2 text-sm">{visibleNetworkError ? "Não foi possível verificar a subscrição. Tente novamente." : loading || previewLoading ? "Consultando os contratos…" : blockDescription ?? "A emissão cabe nas cotas autorizadas e no limite atestado."}</p></div>
        <Button data-tour="subscribe" size="lg" type="button" disabled={Boolean(calculation.block || busy || loading || previewLoading || visibleNetworkError)} onClick={() => void subscribe()}>{busy === "approve" ? "Autorizando…" : busy === "subscribe" ? "Enviando…" : "Subscrever"}</Button>
        <Button size="lg" variant="outline" type="button" disabled={Boolean(busy || loading)} onClick={() => void faucet()}>{busy === "faucet" ? "Depositando…" : "Depositar tUSD"}</Button>
        <p className="text-sm text-muted-foreground">Depósito de até US$ 10.000,00 por hora por carteira.</p>
        <p className="text-sm" aria-live="polite">{message}</p>
        <TxLinks entries={txLog.entries} />
      </section>
      <div className="flex min-w-0 flex-col gap-5">
        <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="calculation">
          <h2 className="text-base font-semibold" id="calculation">Cálculo da emissão</h2>
          {networkError ? <p className="mt-3">Indisponível</p> : loading ? <p className="mt-3">Carregando…</p> : <Table className="mt-3 table-fixed">
            <caption className="sr-only">Cálculo da emissão</caption>
            <TableBody>
              <TableRow><TableHead scope="row" className="h-14 whitespace-normal px-0">Preço por cota <small className="block">NAV atual</small></TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={snapshot.nav} tusd={formatUsd6(snapshot.nav)} /></TableCell></TableRow>
              <TableRow><TableHead scope="row" className="h-14 whitespace-normal px-0">Quantidade</TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums">{qty.toLocaleString("pt-BR")}</TableCell></TableRow>
              <TableRow className="font-semibold"><TableHead scope="row" className="h-14 whitespace-normal px-0 font-semibold text-foreground">Você paga</TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={calculation.paymentUsd6} tusd={formatUsd6(calculation.paymentUsd6)} /></TableCell></TableRow>
              <TableRow><TableHead scope="row" className="h-14 whitespace-normal px-0"><Termo nome="Teto de emissão atestado">Valor máximo declarado pelo emissor na atestação.</Termo> <small className="block">Válido até {formatTimestamp(snapshot.validUntil)}</small></TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={snapshot.attested} tusd={formatUsd6(snapshot.attested)} /></TableCell></TableRow>
              <TableRow><TableHead scope="row" className="h-14 whitespace-normal px-0">Emitido depois desta subscrição</TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={calculation.issuedAfterUsd6} tusd={formatUsd6(calculation.issuedAfterUsd6)} /></TableCell></TableRow>
              <TableRow><TableHead scope="row" className="h-14 whitespace-normal px-0"><Termo nome="Folga em tUSD e cotas">Diferença entre o teto atestado e o valor emitido após esta subscrição.</Termo></TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={calculation.headroomAfterUsd6} tusd={formatUsd6(calculation.headroomAfterUsd6)} /><span className="block">{calculation.headroomAfterShares.toLocaleString("pt-BR")} cotas</span></TableCell></TableRow>
              <TableRow><TableHead scope="row" className="h-14 whitespace-normal px-0">Capacidade restante <small className="block">{snapshot.supply.toLocaleString("pt-BR")} emitidas de {snapshot.authorized.toLocaleString("pt-BR")} autorizadas</small></TableHead><TableCell className="whitespace-normal px-0 text-right font-mono tabular-nums">{calculation.remainingShares.toLocaleString("pt-BR")} cotas</TableCell></TableRow>
            </TableBody>
          </Table>}
        </section>
        <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="allocation">
          <h2 className="text-base font-semibold" id="allocation">Para onde vai o dinheiro</h2>
          <p className="mt-3 text-sm text-muted-foreground">O pagamento entra no caixa do fundo e é aplicado nos percentuais-alvo; o resto fica em caixa (tUSD). Seu pagamento não muda o NAV.</p>
          {networkError ? <p className="mt-3">Indisponível</p> : loading ? <p className="mt-3">Carregando…</p> : <div className="mt-4 flex flex-col gap-4">
            {calculation.allocation.assetUsd6.map((value, index) => <div className="min-w-0" key={index}>
              <div className="flex flex-wrap justify-between gap-x-3 text-sm"><span><Icone chave={feedDetails(snapshot.feeds[index] ?? "", index).icon} /> {feedDetails(snapshot.feeds[index] ?? "", index).name}</span><span className="text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={value} tusd={formatUsd6(value)} /><span className="block">{calculation.allocation.assetPercents[index].toLocaleString("pt-BR")}% do pagamento</span></span></div>
              <Progress role="progressbar" className="mt-2" value={calculation.allocation.assetPercents[index]} aria-label={feedDetails(snapshot.feeds[index] ?? "", index).name} aria-valuenow={calculation.allocation.assetPercents[index]} />
            </div>)}
            <div className="min-w-0"><div className="flex flex-wrap justify-between gap-x-3 text-sm"><span>Caixa do fundo</span><span className="text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={calculation.allocation.cashUsd6} tusd={formatUsd6(calculation.allocation.cashUsd6)} /><span className="block">{calculation.allocation.cashPercent.toLocaleString("pt-BR")}% + resto de arredondamento</span></span></div><Progress role="progressbar" className="mt-2" value={calculation.allocation.cashPercent} aria-label="Caixa do fundo" aria-valuenow={calculation.allocation.cashPercent} /></div>
          </div>}
        </section>
        <p className="text-sm text-muted-foreground">A atestação é uma declaração de confiança do emissor, não uma prova de reservas. O teto é calculado ao NAV do momento.</p>
      </div>
    </div>
  </Shell>;
}

function blockText(block: SubscribeCalculation["block"], snapshot: Snapshot, calculation: SubscribeCalculation): string | null {
  switch (block) {
    case "INSUFFICIENT_TUSD": return "Saldo insuficiente de tUSD. Use “Depositar tUSD” ou reduza a quantidade.";
    case "INVALID_QUANTITY": return "Quantidade inválida. Informe uma quantidade inteira maior que zero.";
    case "ORACLE_STALE": return `${explain(9, snapshot.now > snapshot.navTs ? snapshot.now - snapshot.navTs : 0n).mensagem} ${explain(9).acao}`;
    case "ORACLE_FALLBACK": return `${explain(19).mensagem} Aguarde um NAV Chainlink fresco para subscrever.`;
    case "ATTESTATION_EXPIRED": return `${explain(10, snapshot.validUntil).mensagem} ${explain(10).acao}`;
    case "CAPACITY_EXCEEDED": return `${explain(20, calculation.remainingShares).mensagem} ${explain(20, calculation.remainingShares).acao}`;
    case "OVER_COLLATERAL": {
      const availableUsd6 = snapshot.attested > calculation.currentIssuedUsd6
        ? snapshot.attested - calculation.currentIssuedUsd6
        : 0n;
      const availableShares = snapshot.nav > 0n ? availableUsd6 / snapshot.nav : 0n;
      return `${explain(11, availableShares).mensagem} Antes desta tentativa, havia ${formatUsd6(availableUsd6)} (${availableShares.toLocaleString("pt-BR")} cotas) de folga. Depois dela restam ${formatUsd6(calculation.headroomAfterUsd6)}. ${explain(11).acao}`;
    }
    case "PERSONA_NOT_APPROVED": return "Esta persona não está aprovada no registro de identidades. Peça ao emissor que a aprove.";
    case "COMPLIANCE": {
      const failure = calculation.complianceFailure;
      if (!failure) return "A prévia de compliance recusou esta emissão.";
      const explanation = explain(failure.code, failure.code === 8 ? snapshot.nav : failure.data);
      return `${explanation.mensagem} ${explanation.acao}`;
    }
    default: return null;
  }
}

function navLabel(source: number, fresh: boolean, ts: bigint, now: bigint) {
  if (!fresh) return "NAV desatualizado · ORACLE_STALE";
  const age = now > ts ? Number(now - ts) : 0;
  if (source === 2) return `NAV de reserva · há ${age} s`;
  return `NAV Chainlink · há ${age} s`;
}

function formatTimestamp(value: bigint) { return value === 0n ? "—" : new Date(Number(value) * 1000).toLocaleString("pt-BR"); }

function contractError(error: unknown, abis: readonly Abi[] = [FundTokenAbi]): string {
  return translateContractError(error, abis);
}
