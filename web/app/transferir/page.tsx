"use client";
import { useCambio } from "@/lib/cambio/context";
import { IconeFundo } from "@/components/IconeFundo";

import { useAgentFund } from "@/agent/ui/AgentProvider";
import { useEffect, useRef, useState } from "react";
import { isAddress } from "viem";
import { Shell } from "@/components/Shell";
import { BlocoComoLer, Campo, SeloEstado } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSession } from "@/lib/session";
import { PERSONAS, getPersona, personaAddress, type PersonaId } from "@/lib/personas";
import { previewTransfer, sendTransfer, walletData } from "@/lib/contracts";
import { useTxLog } from "@/lib/tx-log";
import { TxLinks } from "@/components/TxLinks";
import { useRead } from "@/lib/hooks/useRead";
import { montarPrevia, explain } from "@/lib/explain";
import { FUNDS, fundLabel } from "@/lib/funds";
import { useFundCatalog } from "@/lib/fund-catalog";
import { guestId, listGuests, type GuestRecord } from "@/lib/guests";
import { filterRegistered, jurisdictionOf } from "@/lib/contracts/identity";
import { formatTransferValue } from "@/lib/transfer-value";
import { guidedQuantity, isCurrentPreview, type GuidedAmount } from "@/lib/roteiro-core";
import { reportTour, tourStep } from "@/lib/roteiro-eventos";
import { autoFund, sendControl } from "@/lib/transfer-send";
import { translateContractError } from "@/lib/revert-translation";
import { FundTokenAbi } from "@/lib/generated/abis";
import { useTourProgress } from "@/lib/roteiro";

export default function Transferir() {
  const session = useSession();
  const [fund, setFund] = useState(0);
  useAgentFund(fund);
  const [toId, setTo] = useState<PersonaId>("D");
  const [raw, setRaw] = useState("");
  const [qty, setQty] = useState("10");
  const [qtyEdited, setQtyEdited] = useState(false);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [requestedFund, setRequestedFund] = useState<number | null>(null);
  const [manualFund, setManualFund] = useState(false);
  const manualPersona = useRef(session.persona);
  if (manualPersona.current !== session.persona) { manualPersona.current = session.persona; setManualFund(false); }
  const [guests, setGuests] = useState<GuestRecord[]>([]);
  const txLog = useTxLog();
  const catalog = useFundCatalog();
  const funds = catalog.data ?? FUNDS;
  const from = personaAddress(session.persona);
  // De quem é a última leitura de saldos: ao trocar de persona, useRead mantém os dados anteriores até a nova leitura.
  const balancesFrom = useRef("");
  const balances = useRead(() => Promise.all(funds.map(async (item) => ({ index: item.index, ...await walletData(item.index, from) }))).then((items) => { balancesFrom.current = from; return items; }), [from, catalog.data]);
  useEffect(() => { void filterRegistered(listGuests(), jurisdictionOf).then(setGuests); }, []);
  // Roteiro guiado: destinatário e quantidade chegam pela sessão; a quantidade é calculada com saldos atuais.
  const [guidedAmount, setGuidedAmount] = useState<GuidedAmount | null>(null);
  // Fundo fixado pelo roteiro; sem ele, a tela escolhe o primeiro fundo com saldo.
  const [pinnedFund, setPinnedFund] = useState<number | null>(null);
  useEffect(() => {
    function applyGuided() {
      if (sessionStorage.getItem("d9-guided-route") !== "/transferir") return;
      const guided = sessionStorage.getItem("d9-guided-recipient");
      const amount = sessionStorage.getItem("d9-guided-amount");
      if (!guided && !amount) return;
      const guidedFund = Number(sessionStorage.getItem("d9-guided-fund") ?? "NaN");
      setPinnedFund(Number.isInteger(guidedFund) ? guidedFund : null);
      if (Number.isInteger(guidedFund)) setManualFund(false);
      if (Number.isInteger(guidedFund)) setFund(guidedFund);
      if (guided && PERSONAS.some((persona) => persona.id === guided)) { setRaw(""); setTo(guided as PersonaId); }
      if (amount === "one" || amount === "all" || amount === "over-limit") { setGuidedAmount(amount); setQty(""); }
      setResult("");
      txLog.clear();
      // As chaves ficam enquanto o passo do roteiro estiver ativo: recarregar a página preenche de novo.
    }
    applyGuided();
    window.addEventListener("d9-guided", applyGuided);
    return () => window.removeEventListener("d9-guided", applyGuided);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- txLog.clear é estável o bastante; reler só no evento
  }, []);
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("fundo");
    if (param !== null && /^\d+$/.test(param)) setRequestedFund(Number(param));
  }, []);
  useEffect(() => {
    const holding = balancesFrom.current === from ? balances.data?.find((item) => item.balance > 0n)?.index : undefined;
    const next = autoFund({ pinned: pinnedFund, manual: manualFund, requested: requestedFund, funds: funds.map((item) => item.index), holding });
    if (next !== undefined) setFund(next);
  }, [balances.data, pinnedFund, requestedFund, funds, manualFund, from]);
  const to = raw && isAddress(raw) ? raw : personaAddress(toId);
  useEffect(() => {
    if (!guidedAmount || !balances.data || balancesFrom.current !== from) return;
    const target = pinnedFund ?? balances.data.find((item) => item.balance > 0n)?.index;
    if (target !== undefined && fund !== target) return; // espera o fundo certo ser selecionado
    const sender = balances.data.find((item) => item.index === fund);
    if (!sender) return;
    let cancelled = false;
    void (async () => {
      let recipient: Awaited<ReturnType<typeof walletData>> | undefined;
      if (guidedAmount === "over-limit") { try { recipient = await walletData(fund, to); } catch { recipient = undefined; } }
      if (cancelled) return;
      setQty(guidedQuantity(guidedAmount, { senderBalance: sender.balance, recipientBalance: recipient?.balance, authorizedShares: recipient?.authorizedShares, maxBps: recipient?.maxBps }).toString());
      setGuidedAmount(null);
    })();
    return () => { cancelled = true; };
  }, [guidedAmount, balances.data, fund, to, from, pinnedFund]);
  const amount = /^\d+$/.test(qty) ? BigInt(qty) : 0n;
  const nav = balances.error ? undefined : balances.data?.find((item) => item.index === fund)?.nav;
  const { taxaE6 } = useCambio();
  const estimatedValue = formatTransferValue(amount, nav, taxaE6);
  const previewKey = `${fund}:${from}:${to}:${amount}`;
  const query = useRead(async () => ({ key: previewKey, items: await previewTransfer(fund, from, to, amount) }), [fund, from, to, amount.toString()]);
  const rows = montarPrevia((query.data?.items ?? []).map((item) => ({ code: Number(item.code), data: item.data })));
  const blocked = rows.some((item) => item.estado === "bloqueado");
  const current = isCurrentPreview(previewKey, query.data?.key);
  const balance = !balances.error && !balances.loading && balancesFrom.current === from ? balances.data?.find((item) => item.index === fund)?.balance : undefined;
  const control = sendControl({ raw, amount, balance, loading: query.loading, failed: Boolean(query.error), current, blocked: current && blocked, busy });
  // Passo do roteiro que ainda espera a pessoa ver a recusa na prévia.
  const tour = useTourProgress();
  // Solta o fundo fixado só quando o roteiro encerra; na carga da página ele ainda pode estar nulo.
  const hadTour = useRef(false);
  useEffect(() => { if (hadTour.current && !tour) setPinnedFund(null); hadTour.current = Boolean(tour); }, [tour]);
  const personaNow = useRef(session.persona);
  personaNow.current = session.persona;
  useEffect(() => { if (!sending.current) { setResult(""); txLog.clear(); } }, [session.persona, fund, to]);
  const previewStep = tour && !tour.done.includes("preview") ? tour.step : null;
  const previewBlocks = !query.loading && !query.error && amount > 0n && isCurrentPreview(previewKey, query.data?.key) && rows.some((item) => item.estado === "bloqueado");
  useEffect(() => {
    if (previewStep === null || guidedAmount || !previewBlocks || sessionStorage.getItem("d9-guided-route") !== "/transferir") return;
    reportTour({ step: previewStep, name: "preview-blocked", fund });
  }, [previewStep, guidedAmount, previewBlocks, fund]);
  async function submit(force: boolean) {
    if (sending.current || !control.enabled) return;
    sending.current = true;
    setBusy(true);
    // Depois do envio a tela fica no mesmo fundo, mesmo que o saldo dele zere.
    setManualFund(true);
    const sentBy = session.persona;
    const step = tourStep();
    try {
      setResult("Enviando; aguardando confirmação…");
      const label = force ? "Transferir (enviar mesmo assim)" : "Transferir cotas";
      const response = await sendTransfer(fund, session.persona, to, amount, force, (hash, status) => txLog.add(label, hash, status));
      setResult(response.receipt.status !== "success" ? "Transação revertida on-chain." : response.blocked.length ? blockedResult(Number(response.blocked[0].code), response.blocked[0].data) : `Transferência concluída. ${estimatedValue}`);
      if (response.receipt.status === "success" && !response.blocked.length) { setQty(""); setQtyEdited(false); }
      if (response.receipt.status !== "success") reportTour({ step, name: "failed", message: "Transação revertida on-chain. Tente de novo." });
      else if (!response.blocked.length) reportTour({ step, name: "transfer-ok", fund });
      else if (force) reportTour({ step, name: "transfer-blocked", fund });
      else reportTour({ step, name: "failed", message: "O contrato bloqueou o envio. Veja o resultado na tela." });
      await Promise.all([query.reload(), balances.reload()]);
    } catch (error) {
      const typed = error as Error & { decoded?: { code: number; data: bigint } };
      setResult(typed.decoded ? `Recusada pelo contrato: ${explain(typed.decoded.code, typed.decoded.data).mensagem} O que fazer: ${explain(typed.decoded.code, typed.decoded.data).acao}` : translateContractError(error, [FundTokenAbi]));
      if (typed.decoded && force) reportTour({ step, name: "transfer-blocked", fund });
      else reportTour({ step, name: "failed", message: "O envio não foi concluído. Veja o resultado na tela e tente de novo." });
      await Promise.all([query.reload(), balances.reload()]);
    } finally {
      sending.current = false;
      setBusy(false);
      if (personaNow.current !== sentBy) { setResult(""); txLog.clear(); }
    }
  }
  const persona = getPersona(session.persona) ?? getPersona("A")!;
  const blockedCount = rows.filter((item) => item.estado === "bloqueado").length;
  const resultState = result.startsWith("Enviando;") ? "pendente" : result.startsWith("Transferência concluída.") ? "permitido" : "bloqueado";
  return <Shell>
    <div className="flex items-center gap-3"><img className="av m" src={persona.avatar} alt="" /><div><span className="text-sm text-muted-foreground"><IconeFundo fundo={fund} /> {fundLabel(fund)} · enviando como {persona.completo}</span><h1 className="text-2xl font-semibold">Transferir cotas</h1></div></div>
    <BlocoComoLer>Antes de enviar, a prévia pergunta ao contrato, regra por regra, se a transferência passa. “Enviar mesmo assim” registra a tentativa no contrato.</BlocoComoLer>
    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
      <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5">
        <h2 className="text-base font-semibold">Nova transferência</h2>
        <div className="mt-4 flex min-w-0 flex-col gap-4">
          <Campo label="Fundo (token)" htmlFor="transfer-fund"><select className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id="transfer-fund" value={fund} onChange={(event) => { setRequestedFund(null); setPinnedFund(null); setManualFund(true); setFund(Number(event.target.value)); }}>{funds.map((item) => <option key={item.index} value={item.index}>{item.symbol} · saldo {balances.data?.find((balance) => balance.index === item.index)?.balance.toString() ?? "…"}</option>)}</select></Campo>
          <Campo label="Destinatário" htmlFor="dest"><select className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id="dest" value={toId} onChange={(event) => { setRaw(""); setTo(event.target.value as PersonaId); }}>{PERSONAS.map((item) => <option key={item.id} value={item.id}>{item.nome} ({item.id}) · {personaAddress(item.id)}</option>)}{guests.filter((guest) => guest.address.toLowerCase() !== from.toLowerCase()).map((guest) => <option key={guest.address} value={guestId(guest.address)}>{guest.name} (convidado) · {guest.address}</option>)}</select><Input className="h-11 min-w-0" aria-label="Ou cole endereço" placeholder="Ou cole um endereço 0x…" value={raw} onChange={(event) => setRaw(event.target.value)} /><span className="break-all font-mono text-xs text-muted-foreground">{raw && !isAddress(raw) ? "" : to}</span>{raw && !isAddress(raw) && <p className="text-sm text-perda" role="alert">{control.hint}</p>}</Campo>
          <Campo label="Quantidade de cotas" htmlFor="qtd"><Input className="h-11 font-mono tabular-nums" id="qtd" inputMode="numeric" value={qty} onChange={(event) => { setQtyEdited(true); setQty(event.target.value); }} /><p className="font-mono text-sm text-muted-foreground tabular-nums">{estimatedValue}</p></Campo>
          <Button data-tour={control.button === "force" ? "transfer-force" : "transfer-send"} size="lg" disabled={!control.enabled} onClick={() => void submit(control.button === "force")}>{busy ? "Enviando…" : control.button === "force" ? "Enviar mesmo assim" : "Enviar"}</Button>
          {control.hint && (amount > 0n || qtyEdited) && !guidedAmount && !(raw && !isAddress(raw)) && <p className="text-sm text-perda" role="alert">{control.hint}</p>}
          {control.button === "force" && <p className="text-sm text-muted-foreground">“Enviar mesmo assim” registra a tentativa no contrato.</p>}
        </div>
      </section>
      <div className="flex min-w-0 flex-col gap-5">
        <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-live="polite" data-tour="transfer-preview">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold">Prévia do contrato · {fundLabel(fund)}</h2>{!query.loading && !query.error && current && query.data && <SeloEstado estado={blockedCount ? "bloqueado" : "permitido"}>{blockedCount ? `${blockedCount} ${blockedCount === 1 ? "regra bloqueia" : "regras bloqueiam"}` : "Permitida"}</SeloEstado>}</div>
          {(query.loading || !current && !query.error) ? <p className="mt-4">Consultando regras…</p> : query.error ? <div className="mt-4" role="alert"><p>Falha ao consultar o contrato: {String(query.error)}</p><Button variant="outline" onClick={() => void query.reload()}>Tentar novamente</Button></div> : <ul className="mt-4 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">{rows.map((item) => <li className="flex min-w-0 flex-wrap items-start gap-3 py-3" key={item.id}><SeloEstado estado={item.estado}>{item.estado === "permitido" ? "Permitido" : "Bloqueado"}</SeloEstado><div className="min-w-0 flex-1 basis-40"><span className="text-sm font-medium">{item.nome}</span>{item.explicacao && <p className="mt-1 break-words text-sm text-muted-foreground">{item.explicacao.mensagem} {item.explicacao.acao}<br /><span className="font-mono text-xs">código {item.explicacao.code} · {item.explicacao.name}</span></p>}</div></li>)}</ul>}
        </section>
        {result && <Card className={`min-w-0 gap-3 rounded-md p-5 shadow-none ${resultState === "permitido" ? "border-[var(--estado-permitido)]" : resultState === "pendente" ? "border-[var(--estado-pendente)]" : "border-[var(--estado-bloqueado)]"}`} aria-live="assertive"><h2 className="text-base font-semibold">Resultado da transação</h2><SeloEstado estado={resultState}>{resultState === "permitido" ? "Permitido" : resultState === "pendente" ? "Pendente" : "Bloqueado"}</SeloEstado><p className="break-words text-sm">{result}</p></Card>}
      </div>
    </div>
    <TxLinks entries={txLog.entries} />
  </Shell>;
}

function blockedResult(code: number, data: bigint) {
  const detail = explain(code, data);
  return `Transferência bloqueada pelo contrato: ${detail.mensagem} O que fazer: ${detail.acao} (código ${code} · ${detail.name}). A tentativa ficou registrada.`;
}
