"use client";
import { Valor } from "@/components/Valor";
import { IconeFundo } from "@/components/IconeFundo";

import { operatorFetch } from "@/lib/operator-fetch";
import { OperatorToken } from "@/components/OperatorToken";
import { revertData } from "@/lib/revert-data";
import { useEffect, useRef, useState } from "react";
import { createWalletClient, decodeErrorResult, decodeEventLog, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { Shell } from "@/components/Shell";
import { useSession } from "@/lib/session";
import { FUNDS } from "@/lib/funds";
import { useFundCatalog } from "@/lib/fund-catalog";
import { LinkExplorador, SeloEstado } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { collectLogs } from "@/lib/logs";
import { useTxLog } from "@/lib/tx-log";
import { reportTour, tourStep } from "@/lib/roteiro-eventos";
import { revokeEvent } from "@/lib/roteiro-core";
import { TxLinks } from "@/components/TxLinks";
import { PERSONAS, getPersona, personaAccount, personaAddress, type PersonaId } from "@/lib/personas";
import { chain, explorerTx, walletTransport } from "@/lib/chain";
import { explain, explainMarketError } from "@/lib/explain";
import { formatUsd } from "@/lib/market-view";
import { decodeTransferRestricted } from "@/lib/decode";
import { FundTokenAbi, SecondaryMarketAbi } from "@/lib/generated/abis";
import { fundAddress, MARKET, publicClient, REGISTRY, USD } from "@/lib/contracts/clients";
import { identity } from "@/lib/contracts/identity";

const erc20Allowance = parseAbi(["error ERC20InsufficientAllowance(address spender,uint256 allowance,uint256 needed)"]);
const usdAbi = parseAbi(["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
const refusedEvent = parseAbiItem("event SettlementRefused(uint256 indexed id,address indexed fund,uint8 code,uint256 data)");
const settledEvent = parseAbiItem("event Settled(uint256 indexed id,address indexed fund,address buyer,address seller,uint256 qty,uint256 price,uint256 buyerPays,uint256 sellerReceives,uint256 treasuryAmount,uint8 source,uint64 navTs)");

interface AttackResult { text: string; code?: number; label?: string; refused?: boolean; hash?: Hex; }

const deepData = revertData;

function walletFor(persona: PersonaId) {
  return createWalletClient({ account: personaAccount(persona), chain, transport: walletTransport() });
}

function nameFor(address: string) {
  return PERSONAS.find((persona) => personaAddress(persona.id).toLowerCase() === address.toLowerCase())?.completo ?? `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function AttackCard({ title, description, run, resetKey, disabled = false, disabledText, simulationNote = false }: { title: string; description: string; run: () => Promise<AttackResult>; resetKey?: string; disabled?: boolean; disabledText?: string; simulationNote?: boolean }) {
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<AttackResult>();
  const [error, setError] = useState("");
  const currentKey = useRef(resetKey);
  currentKey.current = resetKey;
  useEffect(() => { setResult(undefined); setError(""); }, [resetKey]);

  async function attempt() {
    setWorking(true); setResult(undefined); setError("");
    const key = resetKey;
    try { const value = await run(); if (currentKey.current === key) setResult(value); }
    catch (cause) { if (currentKey.current === key) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setWorking(false); }
  }

  return <Card className="min-w-0 gap-4 rounded-md border-[var(--border-subtle)] p-5 shadow-none">
    <h2 className="text-lg font-semibold">{title}</h2>
    <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
    <Button
      size="lg"
      className="w-full sm:w-fit"
      type="button"
      disabled={disabled || working}
      onClick={() => void attempt()}
    >
      {working ? "Enviando…" : "Tentar"}
    </Button>
    {simulationNote && <p className="text-sm text-muted-foreground">A rede recusa na simulação, por isso não há transação no explorador. Para registrar a recusa, use Transferir &gt; Enviar mesmo assim.</p>}
    {disabled && <p className="text-sm text-muted-foreground">{disabledText}</p>}
    {error && <p className="break-words text-sm text-perda" role="alert">{error}</p>}
    {result && (
      <div className="min-w-0 space-y-3 rounded-md border border-[var(--border-subtle)] bg-background p-4 text-sm break-words" aria-live="polite">
        <SeloEstado estado={result.refused || result.code !== undefined ? "bloqueado" : "permitido"}>
          {result.refused || result.code !== undefined ? "Recusada" : "Resultado"}
        </SeloEstado>
        <h3 className="text-base font-semibold">Resposta do contrato</h3>
        <p>{result.text}</p>
        {result.code !== undefined && (
          <p className="break-all font-mono text-xs text-muted-foreground">{explain(result.code).name} · código {result.code}</p>
        )}
        {result.label && <p className="break-all font-mono text-xs text-muted-foreground">{result.label}</p>}
        {result.hash && (
          <LinkExplorador href={explorerTx(result.hash)}>
            {result.hash.slice(0, 8)}…{result.hash.slice(-6)}
          </LinkExplorador>
        )}
      </div>
    )}
  </Card>;
}

function TransferAttack({ persona, fund }: { persona: PersonaId; fund: number }) {
  const recipient = persona === "D" ? "A" : "D";
  const recipientName = persona === "D" ? "Helena" : "Carlos";
  return <AttackCard resetKey={`${persona}:${fund}`} title={`1. Transferência direta para ${recipientName}`} simulationNote description={`${getPersona(persona)?.completo ?? "A pessoa selecionada"} tenta enviar uma cota a ${recipientName} diretamente pelo contrato.`} run={async () => {
    const wallet = walletFor(persona);
    try {
      const hash = await wallet.writeContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "transfer", args: [personaAddress(recipient), 1n] });
      await publicClient().waitForTransactionReceipt({ hash });
      return { text: "A transferência foi aceita pelo contrato.", hash };
    } catch (error) {
      const data = deepData(error);
      const decoded = data ? decodeTransferRestricted(data) : null;
      if (decoded) return { text: `${explain(decoded.code, decoded.data).mensagem} ${explain(decoded.code, decoded.data).acao}`, code: decoded.code };
      throw error;
    }
  }} />;
}

function AllowanceAttack({ persona, fund }: { persona: PersonaId; fund: number }) {
  return <AttackCard resetKey={`${persona}:${fund}`} title="2. Transferência sem autorização" simulationNote description={`${getPersona(persona)?.completo ?? "A pessoa selecionada"} tenta mover uma cota de outra pessoa sem autorização.`} run={async () => {
    const source: PersonaId = persona === "A" ? "B" : "A";
    const wallet = walletFor(persona);
    try {
      const hash = await wallet.writeContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "transferFrom", args: [personaAddress(source), personaAddress("D"), 1n] });
      await publicClient().waitForTransactionReceipt({ hash });
      return { text: "A transferência foi aceita.", hash };
    } catch (error) {
      const data = deepData(error);
      if (data) {
        try {
          const decoded = decodeErrorResult({ abi: erc20Allowance, data });
          if (decoded.errorName === "ERC20InsufficientAllowance") {
            return { text: `${getPersona(persona)?.completo ?? "A pessoa selecionada"} não tem autorização para mover as cotas de ${getPersona(source)?.completo ?? "outra pessoa"}.`, label: "ERC20InsufficientAllowance", refused: true };
          }
        } catch { /* Abaixo mostramos o erro real devolvido pelo node. */ }
      }
      throw error;
    }
  }} />;
}

function DoubleAcceptAttack({ fund }: { fund: number }) {
  const [orderId, setOrderId] = useState<bigint>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    setOrderId(undefined); setLoading(true);
    void collectLogs((fromBlock, toBlock) => publicClient().getLogs({ address: MARKET, event: settledEvent, args: { fund: fundAddress(fund) }, fromBlock, toBlock })).then((logs) => {
      const latest = logs.sort((first, second) => Number(second.blockNumber! - first.blockNumber!) || (second.logIndex ?? 0) - (first.logIndex ?? 0))[0];
      if (mounted && latest?.args.id !== undefined) setOrderId(latest.args.id);
    }).catch(() => undefined).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [fund]);
  return <AttackCard title="3. Aceitar a mesma oferta duas vezes" description={orderId ? `Tenta aceitar a oferta #${orderId} novamente; o contrato registra OFFER_NOT_OPEN.` : "Usa uma oferta já liquidada do fundo atual."} disabled={loading || !orderId} disabledText={loading ? "Procurando a última oferta liquidada…" : "Ainda não há oferta liquidada. Crie e liquide uma no Mercado para habilitar este ataque."} run={async () => {
    if (!orderId) throw new Error("Não há oferta liquidada para repetir.");
    const order = await publicClient().readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "getOrder", args: [orderId] });
    const attacker = PERSONAS.find((candidate) => personaAddress(candidate.id).toLowerCase() !== order.maker.toLowerCase());
    if (!attacker) throw new Error("Não há outra persona para repetir o aceite.");
    const wallet = walletFor(attacker.id);
    const hash = await wallet.writeContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "accept", args: [orderId] });
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    const refusal = receipt.logs.map((log) => { try { return decodeEventLog({ abi: [refusedEvent], data: log.data, topics: log.topics }); } catch { return null; } }).find((item) => item?.eventName === "SettlementRefused");
    return refusal?.eventName === "SettlementRefused" ? { text: `${explain(Number(refusal.args.code), refusal.args.data).mensagem}`, code: Number(refusal.args.code), hash } : { text: "A segunda chamada não produziu recusa registrada.", hash };
  }} />;
}

function RevokeAttack({ fund, onRunning }: { fund: number; onRunning: (value: boolean) => void }) {
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(0);
  const [buyer, setBuyer] = useState<PersonaId>();
  const [jurisdiction, setJurisdiction] = useState<number>();
  const [offerId, setOfferId] = useState<bigint>();
  const [before, setBefore] = useState<{ sellerShares: bigint; buyerShares: bigint; sellerUsd: bigint; buyerUsd: bigint }>();
  const [after, setAfter] = useState<typeof before>();
  const txLog = useTxLog();
  const [message, setMessage] = useState("");
  const [refusalCode, setRefusalCode] = useState<number>();

  async function runFlow() {
    const tour = tourStep();
    setRunning(true); onRunning(true); setStep(0); setBefore(undefined); setAfter(undefined); setMessage(""); setRefusalCode(undefined); txLog.clear();
    let revoked: { id: PersonaId; jurisdiction: number } | undefined;
    let createdId: bigint | undefined;
    try {
      const client = publicClient();
      const seller = personaAddress("A");
      const eligible = await Promise.all((["E", "C", "B"] as const).map(async (id) => ({
        id,
        info: await identity(personaAddress(id)),
      })));
      const selected = eligible.find((item) => item.info.approved);
      if (!selected) throw new Error("Não há comprador alternativo aprovado no registro.");
      setBuyer(selected.id); setJurisdiction(selected.info.jurisdiction);
      sessionStorage.setItem(`d9-issuer-jurisdiction-${selected.id}`, String(selected.info.jurisdiction));
      setStep(1);

      const sharesBefore = await client.readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "balanceOf", args: [seller] });
      if (sharesBefore < 1n) throw new Error("Helena Duarte não tem cotas para criar a oferta.");
      const walletA = walletFor("A");
      const shareAllowance = await client.readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "allowance", args: [seller, MARKET] });
      if (shareAllowance < 1n) {
        const approveHash = await walletA.writeContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "approve", args: [MARKET, sharesBefore] });
        txLog.add("Autorizar cotas ao mercado (Helena)", approveHash, "pending");
        const approveReceipt = await client.waitForTransactionReceipt({ hash: approveHash });
        txLog.add("Autorizar cotas ao mercado (Helena)", approveHash, approveReceipt.status === "success" ? "success" : "reverted");
      }
      const nav = await client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "navInfo", args: [fundAddress(fund)] });
      const createHash = await walletA.writeContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "createSell", args: [fundAddress(fund), 1n, nav[0], BigInt(Math.floor(Date.now() / 1000) + 3_600)] });
      txLog.add("Criar oferta de venda (Helena)", createHash, "pending");
      const createReceipt = await client.waitForTransactionReceipt({ hash: createHash });
      txLog.add("Criar oferta de venda (Helena)", createHash, createReceipt.status === "success" ? "success" : "reverted");
      const created = createReceipt.logs.map((log) => { try { return decodeEventLog({ abi: SecondaryMarketAbi, data: log.data, topics: log.topics }); } catch { return null; } }).find((item) => item?.eventName === "OrderCreated");
      const id = created?.eventName === "OrderCreated" ? created.args.id : undefined;
      if (!id) throw new Error("A oferta foi enviada, mas OrderCreated não foi encontrado no recibo.");
      createdId = id; setOfferId(id); setStep(2);

      const buyerAddress = personaAddress(selected.id);
      const buyerUsd = await client.readContract({ address: USD, abi: usdAbi, functionName: "balanceOf", args: [buyerAddress] });
      const quote = await client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "quote", args: [id, buyerAddress] });
      if (buyerUsd < quote.buyerPays) throw new Error(`${PERSONAS.find((p) => p.id === selected.id)?.completo} não tem tUSD suficiente para o aceite.`);
      const allowance = await client.readContract({ address: USD, abi: usdAbi, functionName: "allowance", args: [buyerAddress, MARKET] });
      if (allowance < quote.buyerPays) {
        const usdHash = await walletFor(selected.id).writeContract({ address: USD, abi: usdAbi, functionName: "approve", args: [MARKET, quote.buyerPays] });
        txLog.add("Autorizar tUSD ao mercado (comprador)", usdHash, "pending");
        const usdReceipt = await client.waitForTransactionReceipt({ hash: usdHash });
        txLog.add("Autorizar tUSD ao mercado (comprador)", usdHash, usdReceipt.status === "success" ? "success" : "reverted");
      }

      const readBalances = async () => ({
        sellerShares: await client.readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "balanceOf", args: [seller] }),
        buyerShares: await client.readContract({ address: fundAddress(fund), abi: FundTokenAbi, functionName: "balanceOf", args: [buyerAddress] }),
        sellerUsd: await client.readContract({ address: USD, abi: usdAbi, functionName: "balanceOf", args: [seller] }),
        buyerUsd: await client.readContract({ address: USD, abi: usdAbi, functionName: "balanceOf", args: [buyerAddress] }),
      });
      setBefore(await readBalances());
      const revokeResponse = await operatorFetch("/api/issuer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "revoke", persona: selected.id }) });
      const revokeBody = await revokeResponse.json() as { hash?: Hex; error?: string };
      if (!revokeResponse.ok || !revokeBody.hash) throw new Error(revokeBody.error ?? "A rota do emissor não conseguiu revogar a identidade.");
      txLog.add("Emissor revoga a identidade do comprador", revokeBody.hash, "pending");
      const revokeReceipt = await client.waitForTransactionReceipt({ hash: revokeBody.hash });
      txLog.add("Emissor revoga a identidade do comprador", revokeBody.hash, revokeReceipt.status === "success" ? "success" : "reverted"); setStep(3);
      if (revokeReceipt.status === "success") revoked = { id: selected.id, jurisdiction: selected.info.jurisdiction };

      const acceptHash = await walletFor(selected.id).writeContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "accept", args: [id] });
      txLog.add("Comprador tenta aceitar a oferta", acceptHash, "pending");
      const receipt = await client.waitForTransactionReceipt({ hash: acceptHash });
      txLog.add("Comprador tenta aceitar a oferta", acceptHash, receipt.status === "success" ? "success" : "reverted");
      const refusal = receipt.logs.map((log) => { try { return decodeEventLog({ abi: [refusedEvent], data: log.data, topics: log.topics }); } catch { return null; } }).find((item) => item?.eventName === "SettlementRefused");
      const finalBalances = await readBalances(); setAfter(finalBalances); setStep(4);
      if (refusal?.eventName === "SettlementRefused") setRefusalCode(Number(refusal.args.code));
      const outcome = refusal?.eventName === "SettlementRefused"
        ? `A oferta foi recusada: ${explain(Number(refusal.args.code), refusal.args.data).mensagem} Os saldos foram lidos antes e depois do aceite.`
        : "O aceite não registrou uma recusa. Confira o estado do registro e do mercado.";
      setMessage(outcome);

      // Limpeza: a demo é compartilhada. Sem isso o comprador ficava revogado (quebrando o roteiro
      // seguinte) e a oferta de Helena continuava aberta no mercado.
      const cleanup: string[] = [];
      try {
        const cancelHash = await walletA.writeContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "cancel", args: [id] });
        txLog.add("Helena cancela a oferta (limpeza da demo)", cancelHash, "pending");
        const cancelReceipt = await client.waitForTransactionReceipt({ hash: cancelHash });
        txLog.add("Helena cancela a oferta (limpeza da demo)", cancelHash, cancelReceipt.status === "success" ? "success" : "reverted");
        if (cancelReceipt.status !== "success") throw new Error("Cancelamento revertido.");
        createdId = undefined;
      } catch { cleanup.push("a oferta não foi cancelada (vence em 1 h)"); }
      const restored = await restoreApproval(selected.id, selected.info.jurisdiction);
      revoked = undefined;
      if (!restored) cleanup.push("a aprovação não foi restaurada; no console do Emissor, use “Aprovar de novo” para o comprador");
      setStep(5);
      // Só agora: antes da limpeza a pessoa poderia avançar e deixar o comprador revogado.
      if (tour !== null) reportTour(revokeEvent(tour, refusal?.eventName === "SettlementRefused", restored, outcome));
      setMessage(cleanup.length ? `${outcome} Atenção: ${cleanup.join("; ")}.` : `${outcome} Depois, o emissor restaurou a aprovação e a oferta foi cancelada, deixando a demo como estava.`);
    } catch (error) {
      let text = error instanceof Error ? error.message : String(error);
      if (createdId !== undefined) {
        try {
          const hash = await walletFor("A").writeContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "cancel", args: [createdId] });
          txLog.add("Helena cancela a oferta (limpeza da demo)", hash, "pending");
          const receipt = await publicClient().waitForTransactionReceipt({ hash });
          txLog.add("Helena cancela a oferta (limpeza da demo)", hash, receipt.status === "success" ? "success" : "reverted");
          if (receipt.status !== "success") throw new Error("Cancelamento revertido.");
        } catch { text += " A oferta não foi cancelada (vence em 1 h)."; }
      }
      // Falhou depois de revogar: devolve a aprovação para não deixar a persona bloqueada para os próximos.
      const restored = revoked ? await restoreApproval(revoked.id, revoked.jurisdiction) : true;
      setMessage(revoked ? `${text} ${restored ? "A aprovação do comprador foi restaurada." : "No console do Emissor, use “Aprovar de novo” para o comprador."}` : text);
      reportTour({ step: tour, name: "failed", message: "O fluxo de revogação não terminou. Veja a mensagem na tela." });
    }
    finally { setRunning(false); onRunning(false); }
  }

  /** Devolve a aprovação ao comprador revogado. Chamada no fim do fluxo e pelo botão; devolve true se confirmou. */
  async function restoreApproval(target: PersonaId | undefined = buyer, knownJurisdiction: number | undefined = jurisdiction): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 500));
      if (await restoreOnce(target, knownJurisdiction)) return true;
    }
    return false;
  }
  async function restoreOnce(target: PersonaId | undefined, knownJurisdiction: number | undefined): Promise<boolean> {
    if (!target) return false;
    try {
      const stored = Number(sessionStorage.getItem(`d9-issuer-jurisdiction-${target}`));
      const jurisdictionToRestore = [1, 2, 9].includes(stored) ? stored : knownJurisdiction ?? 1;
      const response = await operatorFetch("/api/issuer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve", persona: target, jurisdiction: jurisdictionToRestore }) });
      const body = await response.json() as { hash?: Hex; error?: string };
      if (!response.ok || !body.hash) throw new Error(body.error ?? "Não foi possível restaurar a aprovação.");
      txLog.add("Emissor restaura a aprovação", body.hash, "pending");
      const restoreReceipt = await publicClient().waitForTransactionReceipt({ hash: body.hash });
      txLog.add("Emissor restaura a aprovação", body.hash, restoreReceipt.status === "success" ? "success" : "reverted");
      if (restoreReceipt.status !== "success") return false;
      if (target === buyer) setMessage(`Aprovação restaurada com jurisdição ${jurisdictionToRestore}.`);
      return true;
    } catch (error) { if (target === buyer) setMessage(error instanceof Error ? error.message : String(error)); return false; }
  }

  const intact = before && after && before.sellerShares === after.sellerShares && before.buyerShares === after.buyerShares && before.sellerUsd === after.sellerUsd && before.buyerUsd === after.buyerUsd;
  return <Card className="min-w-0 gap-4 rounded-md border-[var(--border-subtle)] p-5 shadow-none md:col-span-2">
    <h2 className="text-lg font-semibold">4. Revogar entre oferta e aceite</h2>
    <p className="text-sm leading-relaxed text-muted-foreground">Fluxo guiado: Helena cria uma oferta, o emissor revoga um comprador aprovado e o comprador tenta aceitar.</p>
    <ol className="grid gap-2 text-sm md:grid-cols-3">
      <li className="rounded-md border border-[var(--border-subtle)] bg-background p-3 aria-[current=step]:border-primary" aria-current={step === 1 ? "step" : undefined}>1. Helena cria oferta de venda</li>
      <li className="rounded-md border border-[var(--border-subtle)] bg-background p-3 aria-[current=step]:border-primary" aria-current={step === 2 ? "step" : undefined}>2. Emissor revoga {buyer ? nameFor(personaAddress(buyer)) : "o comprador aprovado"}</li>
      <li className="rounded-md border border-[var(--border-subtle)] bg-background p-3 aria-[current=step]:border-primary" aria-current={step === 3 ? "step" : undefined}>3. Comprador tenta aceitar</li>
      <li className="rounded-md border border-[var(--border-subtle)] bg-background p-3 aria-[current=step]:border-primary md:col-span-3" aria-current={step >= 4 ? "step" : undefined}>4. Limpeza: o emissor restaura a aprovação e Helena cancela a oferta (a demo volta ao estado anterior)</li>
    </ol>
    <Button data-tour="revoke" size="lg" className="w-full sm:w-fit" type="button" disabled={running} onClick={() => void runFlow()}>
      {running ? "Enviando…" : step > 0 ? "Executar de novo" : "Tentar fluxo guiado"}
    </Button>
    {message && (
      <div className="min-w-0 space-y-3 rounded-md border border-[var(--border-subtle)] bg-background p-4 text-sm break-words" aria-live="polite">
        <SeloEstado estado={message.includes("A oferta foi recusada:") ? "bloqueado" : "pendente"}>
          {message.includes("A oferta foi recusada:") ? "Recusada" : "Resultado"}
        </SeloEstado>
        <h3 className="text-base font-semibold">Resposta do contrato</h3>
        <p>{message}</p>
        {refusalCode !== undefined && <p className="font-mono text-xs text-muted-foreground">{explain(refusalCode).name} · código {refusalCode}</p>}
        {before && after && (
          <div className="flex min-w-0 flex-col gap-1 break-words font-mono text-xs tabular-nums">
            <b>Saldos antes / depois</b>
            <span>Cotas Helena: {before.sellerShares.toString()} / {after.sellerShares.toString()}</span>
            <span>Cotas comprador: {before.buyerShares.toString()} / {after.buyerShares.toString()}</span>
            <span>tUSD Helena: <Valor inline tipo="transacao" usd6={before.sellerUsd} tusd={formatUsd(before.sellerUsd)} /> / <Valor inline tipo="transacao" usd6={after.sellerUsd} tusd={formatUsd(after.sellerUsd)} /></span>
            <span>tUSD comprador: <Valor inline tipo="transacao" usd6={before.buyerUsd} tusd={formatUsd(before.buyerUsd)} /> / <Valor inline tipo="transacao" usd6={after.buyerUsd} tusd={formatUsd(after.buyerUsd)} /></span>
            <strong>{intact ? "Saldos intactos após a recusa." : "Os saldos mudaram; confira a resposta acima."}</strong>
          </div>
        )}
      </div>
    )}
    <TxLinks entries={txLog.entries} />
  </Card>;
}

export default function Burlar() {
  const catalog = useFundCatalog();
  const funds = catalog.data ?? FUNDS;
  const session = useSession();
  const [fund, setFund] = useState(0);
  const [attackRunning, setAttackRunning] = useState(false);

  return (
    <Shell>
      <OperatorToken />
      <div>
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Prova de que a regra está no contrato</span>
        <h1 className="text-2xl font-semibold">Tente burlar</h1>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Cada ataque chama os contratos diretamente. A resposta e os dados vêm da simulação ou do recibo real.
        </p>
        <label className="mt-4 flex max-w-sm flex-col gap-2 text-sm font-medium">
          Fundo dos ataques
          <IconeFundo fundo={fund} />
          <select className="h-11 w-full rounded-md border border-input bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]" aria-label="Fundo dos ataques" disabled={attackRunning} value={fund} onChange={(event) => setFund(Number(event.target.value))}>
            {funds.map((item) => <option key={item.index} value={item.index}>{item.symbol}</option>)}
          </select>
        </label>
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-5 md:grid-cols-2">
        <TransferAttack persona={session.persona} fund={fund} />
        <AllowanceAttack persona={session.persona} fund={fund} />
        <DoubleAcceptAttack key={fund} fund={fund} />
        <RevokeAttack key={fund} fund={fund} onRunning={setAttackRunning} />
      </div>
    </Shell>
  );
}
