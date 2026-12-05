"use client";
import { ApoioReais, Valor } from "@/components/Valor";
import { IconeFundo } from "@/components/IconeFundo";

import { useAgentFund } from "@/agent/ui/AgentProvider";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { Shell } from "@/components/Shell";
import { BannerRede, BlocoComoLer, SeloEstado, Termo } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSession } from "@/lib/session";
import { PERSONAS, getPersona, personaAddress, type Persona, type PersonaId } from "@/lib/personas";
import { guestId } from "@/lib/guests";
import { useRead } from "@/lib/hooks/useRead";
import { currentValue } from "@/lib/latest-request";
import { explain, explainMarketError } from "@/lib/explain";
import { cotas } from "@/lib/format";
import { useTxLog } from "@/lib/tx-log";
import { TxLinks } from "@/components/TxLinks";
import { acceptanceRequirements, explorerLink, readMarket, quoteOrder, sendMarketAction, walletData } from "@/lib/contracts";
import type { MarketOrder, MarketSnapshot } from "@/lib/contracts/market";
import { calculationRows, formatNavDiff, pickOrder, settlementQuote, penaltyNote, combineFundOffers, formatUsd, isPriceInBand, offerActions, offerState, parsePrice, priceBand, stateSeal } from "@/lib/market-view";
import { FUNDS } from "@/lib/funds";
import { NavEvidencia } from "@/components/NavEvidencia";
import { useFundCatalog } from "@/lib/fund-catalog";
import { fundAddress } from "@/lib/contracts/clients";
import { readOrdersOf, readPenaltyContext } from "@/lib/contracts/market";
import { acceptApprovalPlan, offerApprovalPlan } from "@/lib/market-allowance";
import { useTourProgress } from "@/lib/roteiro";
import { ROTEIRO_STEPS } from "@/lib/roteiro-core";
import { reportTour, tourStep } from "@/lib/roteiro-eventos";
import { splitOffers } from "@/lib/offer-tabs";
import { createdOrderId, pickGuidedFund } from "@/lib/roteiro-mercado";

const MARKET_LABELS = {
  createSell: "Criar oferta de venda", createBuy: "Criar oferta de compra", cancel: "Cancelar oferta",
  accept: "Aceitar oferta", usdApprove: "Autorizar tUSD ao mercado", fundApprove: "Autorizar cotas ao mercado", faucet: "Depósito de tUSD",
} as const;
type TxResult = { hash: Hex; text: string; refusal?: { code: number; data: bigint } };

function shortAddress(value: Address): string {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

/** Personas A–E e investidores convidados salvos neste navegador (os demais aparecem pelo endereço). */
function personaForAddress(value: Address): Persona | undefined {
  return PERSONAS.find((persona) => personaAddress(persona.id).toLowerCase() === value.toLowerCase()) ?? getPersona(guestId(value));
}

function expiryLabel(timestamp: bigint): string {
  const remaining = Number(timestamp) - Math.floor(Date.now() / 1000);
  if (remaining <= 0) return "Venceu";
  const hours = Math.floor(remaining / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  return hours ? `Vence em ${hours} h ${minutes} min` : `Vence em ${minutes} min`;
}

function OfferCard({
  order,
  selected,
  persona,
  onSelect,
  onAccept,
  onCancel,
  disabled,
  guided,
  fundSymbol,
  disabledReason,
  feedback,
  market,
}: {
  order: MarketOrder;
  selected: boolean;
  persona: PersonaId;
  onSelect: () => void;
  onAccept: () => void;
  onCancel: () => void;
  disabled: boolean;
  guided: boolean;
  fundSymbol: string;
  disabledReason?: string;
  feedback?: React.ReactNode;
  market?: MarketSnapshot;
}) {
  const state = offerState(order.status);
  const maker = personaForAddress(order.maker);
  const isMaker = order.maker.toLowerCase() === personaAddress(persona).toLowerCase();
  const actions = offerActions(state, isMaker, false);
  const makerName = maker?.completo ?? shortAddress(order.maker);
  const navDiff = state === "Aberta" && market?.nav.fresh ? formatNavDiff(order.price, market.nav.usd6) : null;

  return (
    <Card className={`gap-3 rounded-md border p-4 shadow-none ${selected ? "border-primary" : "border-[var(--border-subtle)]"}`}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {maker && <img className="h-8 w-8 rounded-full" src={maker.avatar} alt="" />}
          <strong className="break-words">#{order.id.toString()} · {makerName}</strong>
        </div>
        <SeloEstado estado={stateSeal(state)}>{state}</SeloEstado>
      </div>
      {state === "Aberta" && order.refusal && <p className="text-sm text-perda">Última tentativa recusada: {explain(order.refusal.code, order.refusal.data, { bandBps: market?.bandBps }).mensagem} {explain(order.refusal.code, order.refusal.data, { bandBps: market?.bandBps }).acao}</p>}
      <div className="flex flex-wrap justify-between gap-2 font-mono text-sm tabular-nums">
        <span>{cotas(order.qty)}</span>
        <span className="flex flex-wrap items-baseline justify-end gap-2">
          <Valor tipo="transacao" usd6={order.price} tusd={`${formatUsd(order.price)}`} />
          {navDiff && <span className="text-muted-foreground" data-testid="offer-nav-diff">{navDiff}</span>}
        </span>
      </div>
      <span className="text-sm text-muted-foreground">{fundSymbol} · {order.side === 0 ? "↓ Venda" : "↑ Proposta de compra"}{state === "Aberta" && ` · ${expiryLabel(order.expiresAt)}`}</span>
      <div className="flex flex-wrap items-center gap-2">
        {actions.showCalculation && <Button size="lg" variant={selected ? "default" : "outline"} type="button" aria-pressed={selected} onClick={onSelect}>Ver cálculo</Button>}
        {actions.canAccept && <Button data-tour={guided ? "market-accept" : undefined} size="lg" variant="outline" type="button" onClick={onAccept} disabled={disabled}>Aceitar</Button>}
        {actions.canCancel && <Button size="lg" variant="outline" type="button" onClick={onCancel} disabled={disabled && !disabledReason?.startsWith("NAV")}>Cancelar</Button>}
        {order.proofHash && explorerLink(order.proofHash) && (
          <a className="inline-flex min-h-11 items-center text-sm text-primary underline" href={explorerLink(order.proofHash)!} target="_blank" rel="noreferrer">{order.proofKind === "refusal" ? "ver recusa" : "ver prova"}</a>
        )}
      </div>
      {disabledReason && (actions.canAccept || (actions.canCancel && !disabledReason.startsWith("NAV"))) && <p className="text-sm">{disabledReason}</p>}
      {feedback}
    </Card>
  );
}

interface QuotePanelProps {
  fund: number;
  order?: MarketOrder;
  quote?: Awaited<ReturnType<typeof quoteOrder>>;
  snapshot?: MarketSnapshot;
  penalty?: string;
}

function QuotePanel({ fund, order, quote, snapshot, penalty }: QuotePanelProps) {
  const settled = Boolean(order && offerState(order.status) === "Liquidada");
  if (!order || !snapshot || (settled ? !order.settlement : !quote)) {
    return (
      <section className="rounded-md border border-[var(--border-subtle)] bg-card p-5" data-tour="market-calc" id="painel-calculo">
        <h2 className="text-base font-semibold">Memória de cálculo</h2>
        <p className="mt-3 text-sm text-muted-foreground" aria-live="polite">{order ? settled ? `Lendo os valores liquidados da oferta #${order.id}…` : `Consultando a cotação da oferta #${order.id}…` : "Escolha uma oferta aberta ou liquidada em “Ver cálculo”."}</p>
      </section>
    );
  }
  if (settled) {
    const settledRows = calculationRows(settlementQuote(order.qty, order.price, order.settlement!), { spread: "Pago pelo comprador", penalty: "Paga pelo vendedor" });
    const link = order.proofHash ? explorerLink(order.proofHash) : null;
    return (
      <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="memoria" data-tour="market-calc" id="painel-calculo">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold" id="memoria">Memória de cálculo</h2>
          <SeloEstado estado="permitido">Liquidada</SeloEstado>
        </div>
        <p className="my-4 text-sm text-muted-foreground">
          Oferta #{order.id.toString()}: {cotas(order.qty)} a <Valor inline tipo="transacao" usd6={order.price} tusd={formatUsd(order.price)} />. Valores gravados na liquidação.
        </p>
        <CalculationTable rows={settledRows} />
        {link && <a className="mt-3 inline-flex min-h-11 items-center text-sm text-primary underline" href={link} target="_blank" rel="noreferrer">Ver transação na blockchain ↗</a>}
      </section>
    );
  }
  const rows = calculationRows(quote!, { spread: `${(Number(snapshot.spreadBps) / 100).toLocaleString("pt-BR")}% do bruto · pago pelo comprador`, penalty: penalty ?? "Não foi possível consultar a regra de penalidade." });
  const maker = personaForAddress(order.maker)?.completo ?? shortAddress(order.maker);
  return (
    <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="memoria" data-tour="market-calc" id="painel-calculo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold" id="memoria">Memória de cálculo</h2>
        <NavEvidencia fund={fund} />
        <SeloEstado estado={snapshot.nav.fresh ? "permitido" : "desatualizado"}>
          NAV {snapshot.nav.source === 1 ? "Chainlink" : snapshot.nav.source === 2 ? "fallback assinado" : "indisponível"} · <Valor inline tipo="transacao" usd6={snapshot.nav.usd6} tusd={formatUsd(snapshot.nav.usd6)} />
        </SeloEstado>
      </div>
      <p className="my-4 text-sm text-muted-foreground">
        Oferta #{order.id.toString()}: {cotas(order.qty)} de {maker} a <Valor inline tipo="transacao" usd6={order.price} tusd={formatUsd(order.price)} />
        {snapshot.nav.fresh && ` (${formatNavDiff(order.price, snapshot.nav.usd6)})`}.{" "}
      </p>
      <CalculationTable rows={rows} />
    </section>
  );
}

function CalculationTable({ rows }: { rows: ReturnType<typeof calculationRows> }) {
  return (
    <Table>
      <caption className="sr-only">Memória de cálculo da oferta em tUSD</caption>
      <TableHeader><TableRow><TableHead className="px-0">Item</TableHead><TableHead className="px-0 text-right">US$</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow className={row.total ? "border-t border-t-border font-medium" : "border-[var(--border-subtle)]"} key={row.label}>
            <TableCell className="h-auto whitespace-normal px-0 py-3">{row.label}<small className="mt-1 block text-xs text-muted-foreground">{row.note}</small></TableCell>
            <TableCell className="h-auto px-0 py-3 text-right font-mono tabular-nums"><Valor tipo="transacao" usd6={row.value} tusd={formatUsd(row.value)} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function Mercado() {
  const session = useSession();
  const [fund, setFund] = useState(0);
  useAgentFund(fund);
  const [offerFund, setOfferFund] = useState(0);
  const catalog = useFundCatalog();
  const funds = catalog.data ?? FUNDS;
  const personaAddressCurrent = personaAddress(session.persona) as Address;
  const snapshotKey = `${fund}:${personaAddressCurrent.toLowerCase()}`;
  const snapshotRead = useRead(async () => ({ key: snapshotKey, data: await readMarket(fund, personaAddressCurrent) }), [snapshotKey]);
  const snapshot = { ...snapshotRead, data: !snapshotRead.error && snapshotRead.data?.key === snapshotKey ? snapshotRead.data.data : undefined };
  const allMarkets = useRead(async () => Promise.all(funds.map(async (item) => {
    try {
      return { index: item.index, symbol: item.symbol, snapshot: await readMarket(item.index, personaAddressCurrent), error: undefined };
    } catch (error) {
      return { index: item.index, symbol: item.symbol, snapshot: undefined, error };
    }
  })), [personaAddressCurrent, catalog.data]);
  const allOffers = combineFundOffers((allMarkets.data ?? []).flatMap((item) => item.snapshot ? [{ index: item.index, symbol: item.symbol, orders: item.snapshot.orders }] : []));
  // Mais recentes primeiro: o id da ordem cresce a cada oferta criada no mercado.
  const [tab, setTab] = useState<"open" | "history">("open");
  const visibleOffers = [...allOffers].sort((a, b) => (a.order.id === b.order.id ? 0 : a.order.id < b.order.id ? 1 : -1));
  const [selectedId, setSelectedId] = useState<bigint>();
  const selectedSource = snapshot.data ?? allMarkets.data?.find((item) => item.index === fund)?.snapshot;
  const selectedOrder = useMemo(() => pickOrder(selectedSource?.orders ?? [], selectedId), [selectedSource, selectedId]);
  const quotable = selectedOrder?.status === 0;
  const penaltyKey = `${fund}:${selectedOrder?.id}:${selectedOrder?.status}:${personaAddressCurrent}`;
  const quote = useRead(async () => ({ key: penaltyKey, value: selectedOrder && quotable ? await quoteOrder(selectedOrder.id, personaAddressCurrent) : undefined }), [penaltyKey]);
  const penalty = useRead(async () => ({ key: penaltyKey, value: selectedOrder && quotable ? penaltyNote({ ...await readPenaltyContext(selectedOrder, personaAddressCurrent), qty: selectedOrder.qty }) : undefined }), [penaltyKey]);
  const currentQuote = currentValue(quote, penaltyKey);
  const currentPenalty = currentValue(penalty, penaltyKey);
  const [side, setSide] = useState<"sell" | "buy">("sell");
  const [quantity, setQuantity] = useState("");
  const [priceText, setPriceText] = useState("");
  const [working, setWorking] = useState(false);
  const [phase, setPhase] = useState("");
  const [result, setResult] = useState<TxResult>();
  const txLog = useTxLog();
  useEffect(() => { setResult(undefined); }, [session.persona]);
  const [actionTarget, setActionTarget] = useState<string>("form");
  const [formError, setFormError] = useState("");

  // Enquanto o fundo recém-escolhido carrega, vale a leitura DELE feita junto com a lista de ofertas.
  const data = snapshot.data ?? allMarkets.data?.find((item) => item.index === fund)?.snapshot;
  // Cada leitura carrega a chave (fundo + persona) que a pediu: dados de outro fundo, de uma resposta atrasada
  // ou que sobraram de uma leitura que falhou nunca validam a nova oferta.
  const offerKey = `${offerFund}:${personaAddressCurrent.toLowerCase()}`;
  const offerMarket = useRead(async () => ({ key: offerKey, data: await readMarket(offerFund, personaAddressCurrent) }), [offerKey]);
  const offerData = offerMarket.data?.key === offerKey ? offerMarket.data.data : undefined;
  const offerWalletRead = useRead(async () => ({ key: offerKey, data: await walletData(offerFund, personaAddressCurrent) }), [offerKey]);
  const offerWallet = { ...offerWalletRead, data: offerWalletRead.data?.key === offerKey ? offerWalletRead.data.data : undefined };
  const offerBand = offerData ? priceBand(offerData.nav.usd6, offerData.bandBps) : undefined;
  // Ao trocar fundo ou persona, useRead mantém os dados anteriores até a nova leitura chegar: não valida com eles.
  const offerLoading = offerMarket.loading || offerWallet.loading || !offerData || !offerWallet.data;
  useEffect(() => { setFormError(""); }, [offerFund, side, quantity, priceText, personaAddressCurrent]);
  const price = parsePrice(priceText);
  const navAgeSeconds = data ? Math.max(0, Math.floor(Date.now() / 1000) - data.nav.timestamp) : 0;
  const navSource = !data?.nav.fresh
    ? "desatualizado"
    : data.nav.source === 1
      ? "Chainlink fresco"
      : data.nav.source === 2
        ? "fallback assinado"
        : "fonte indisponível";
  const navActionBlocked = !data?.nav.fresh;
  const qty = /^\d+$/.test(quantity) ? BigInt(quantity) : 0n;

  // Roteiro guiado: a oferta de Helena chega preenchida, e só a oferta criada ali é destacada (a demo é compartilhada).
  const tour = useTourProgress();
  const marketTour = tour && ROTEIRO_STEPS[tour.step - 1]?.route === "/mercado" ? tour : null;
  const guidedOffer = marketTour?.offer;
  const isGuided = (order: MarketOrder, orderFund: number) => guidedOffer?.fund === orderFund && guidedOffer.id === order.id.toString();
  const needsPrefill = Boolean(marketTour && !marketTour.offer && marketTour.done.length === 0 && session.persona === "A");
  const prefilled = useRef(false);
  const accepting = useRef(false);
  useEffect(() => {
    if (!needsPrefill) { prefilled.current = false; return; }
    if (prefilled.current || !allMarkets.data) return;
    const markets = allMarkets.data;
    const step = marketTour!.step;
    let cancelled = false;
    void (async () => {
      const candidates = await Promise.all(markets.map(async (item) => {
        try {
          const wallet = await walletData(item.index, personaAddress("A") as Address);
          return { index: item.index, released: wallet.released, navFresh: Boolean(item.snapshot?.nav.fresh) };
        } catch { return { index: item.index, released: 0n, navFresh: false }; }
      }));
      if (cancelled) return;
      prefilled.current = true;
      const chosen = pickGuidedFund(candidates);
      const nav = markets.find((item) => item.index === chosen)?.snapshot?.nav.usd6;
      if (chosen === undefined || nav === undefined) return reportTour({ step, name: "failed", message: "Nenhum fundo com cota liberada de Helena e NAV atualizado agora. Siga para o próximo passo." });
      setFund(chosen);
      setOfferFund(chosen);
      setSide("sell");
      setQuantity("1");
      setPriceText(formatUsd(nav).replace("US$ ", ""));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- preenche uma vez por pedido; marketTour só fornece o passo
  }, [needsPrefill, allMarkets.data]);
  useEffect(() => {
    if (!guidedOffer) return;
    setFund(guidedOffer.fund);
    setSelectedId(BigInt(guidedOffer.id));
  }, [guidedOffer?.fund, guidedOffer?.id, session.persona]);
  const guidedRow = allOffers.find((item) => isGuided(item.order, item.fundIndex))?.order;
  const guidedGone = Boolean(guidedRow && offerState(guidedRow.status) !== "Aberta");
  useEffect(() => {
    if (guidedGone && !working && !accepting.current && marketTour) reportTour({ step: marketTour.step, name: "market-offer-gone" });
  }, [guidedGone, working, marketTour]);

  // A demo é compartilhada: enquanto a oferta guiada espera o aceite, relê o mercado de tempos em tempos.
  const watching = Boolean(guidedOffer && !marketTour?.done.includes("accept"));
  const reloadMarkets = allMarkets.reload;
  useEffect(() => {
    if (!watching || working) return;
    const timer = window.setInterval(() => void reloadMarkets(), 20_000);
    return () => window.clearInterval(timer);
  }, [watching, working, reloadMarkets]);

  async function refresh() {
    await Promise.all([snapshot.reload(), quote.reload(), allMarkets.reload(), offerMarket.reload(), offerWallet.reload()]);
  }

  async function runAction(action: Parameters<typeof sendMarketAction>[2], values: Parameters<typeof sendMarketAction>[3] = {}, progressLabel = "Enviando…", actionFund = fund, nextPhase?: string) {
    setWorking(true);
    setPhase(progressLabel);
    setResult(undefined);
    try {
      const label = MARKET_LABELS[action];
      const response = await sendMarketAction(actionFund, session.persona, action, values, (hash, status, extra) => txLog.add(extra ?? label, hash, status));
      const refusal = response.refused[0];
      const refusalData = refusal ? { code: Number(refusal.code), data: refusal.data } : undefined;
      const actionMarket = allMarkets.data?.find((item) => item.index === actionFund)?.snapshot;
      const explanation = refusalData ? explain(refusalData.code, refusalData.data, { bandBps: actionMarket?.bandBps }) : undefined;
      // Passo intermediário (autorização antes de criar a oferta): sem "Transação confirmada." nem recarga,
      // para a pessoa não achar que terminou e sair da página antes da segunda transação.
      if (nextPhase && !refusalData) { setPhase(nextPhase); return { ok: true as const, response }; }
      setResult({ hash: response.hash, text: explanation ? `Liquidação recusada: ${explanation.mensagem} ${explanation.acao}` : "Transação confirmada.", refusal: refusalData });
      setPhase("");
      await refresh();
      return { ok: true as const, response };
    } catch (error) {
      const typed = error as Error & { decoded?: { code: number; data: bigint }; customError?: string };
      const actionMarket = allMarkets.data?.find((item) => item.index === actionFund)?.snapshot;
      const explanation = typed.decoded ? explain(typed.decoded.code, typed.decoded.data, { bandBps: actionMarket?.bandBps }) : undefined;
      setResult({ hash: "0x" as Hex, text: explanation ? `${explanation.mensagem} ${explanation.acao}` : typed.customError ? explainMarketError(typed.customError) : typed.message });
      setPhase("");
      await refresh();
      return { ok: false as const };
    } finally {
      setWorking(false);
    }
  }

  async function createOffer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionTarget("form");
    const step = tourStep();
    setFormError("");
    if (offerLoading) return;
    if (qty <= 0n) return setFormError("Informe uma quantidade inteira maior que zero.");
    if (price === null || price <= 0n) return setFormError("Informe um preço válido com até seis casas decimais.");
    if (!offerData || !offerData.nav.fresh || !isPriceInBand(price, offerData.nav.usd6, offerData.bandBps)) return setFormError("PRICE_OUT_OF_BAND · ajuste o preço para dentro da faixa permitida.");
    if (side === "sell" && offerWallet.data && qty > offerWallet.data.released) {
      const symbol = funds.find((item) => item.index === offerFund)?.symbol ?? "cotas";
      return setFormError(`Você só pode vender ${cotas(offerWallet.data.released)} ${symbol} agora (saldo ${offerWallet.data.balance.toString()}; as demais estão em carência).`);
    }
    if (side === "buy" && offerData && qty * price > offerData.usdBalance) return setFormError(`Saldo de tUSD insuficiente: esta oferta reserva ${formatUsd(qty * price)} e você tem ${formatUsd(offerData.usdBalance)}.`);
    const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 24 * 60 * 60);
    let approvalPlan: ReturnType<typeof offerApprovalPlan>;
    try {
      const open = await readOrdersOf(personaAddressCurrent);
      approvalPlan = offerApprovalPlan({ side, fund: fundAddress(offerFund), qty, price, open, spreadBps: offerData.spreadBps, allowance: side === "sell" ? offerData.shareAllowance : offerData.usdAllowance, nowSec: Math.floor(Date.now() / 1000) });
    } catch {
      return setFormError("Não conseguimos consultar o contrato. Nada foi enviado; tente de novo.");
    }
    if (approvalPlan.needsApproval) {
      const approval = await runAction(side === "sell" ? "fundApprove" : "usdApprove", { amount: approvalPlan.required }, side === "sell" ? "Autorizando cotas ao mercado…" : "Autorizando tUSD ao mercado…", offerFund, "Autorização confirmada (passo 1 de 2). Criando a oferta…");
      if (!approval.ok) return reportTour({ step, name: "failed", message: "A autorização não foi concluída. Veja o resultado da transação e tente de novo." });
    }
    const created = await runAction(side === "sell" ? "createSell" : "createBuy", { qty, price, expiresAt }, approvalPlan.needsApproval ? "Autorização confirmada (passo 1 de 2). Criando a oferta…" : "Enviando…", offerFund);
    const id = created.ok ? createdOrderId(created.response.receipt.logs) : undefined;
    if (id && side === "sell") reportTour({ step, name: "market-created", offer: { fund: offerFund, id } });
    else reportTour({ step, name: "failed", message: id ? "O roteiro precisa de uma oferta de venda." : "A oferta não foi criada. Veja o resultado da transação e tente de novo." });
  }

  /** Mostra uma recusa/aviso onde o usuário vê (Resultado da transação), não escondido no formulário. */
  function showProblem(text: string) {
    setPhase("");
    setResult({ hash: "0x" as Hex, text });
  }

  function navFreshFor(fundIndex: number): boolean {
    return allMarkets.data?.find((item) => item.index === fundIndex)?.snapshot?.nav.fresh ?? (fundIndex === fund ? Boolean(data?.nav.fresh) : false);
  }

  async function acceptOrder(order: MarketOrder, orderFund: number) {
    if (working) return;
    setActionTarget(`${orderFund}:${order.id}`);
    const step = tourStep();
    const guided = isGuided(order, orderFund);
    // Numa falha, relê as ofertas: se a guiada foi levada por outra pessoa, o roteiro volta a "Criar oferta".
    const fail = (message: string) => { if (guided) { reportTour({ step, name: "failed", message }); void allMarkets.reload(); } };
    const problem = (text: string) => { showProblem(text); fail(text); };
    setWorking(true);
    setResult(undefined);
    setPhase("Conferindo a oferta…");
    try {
      if (!navFreshFor(orderFund)) return problem("O NAV deste fundo está desatualizado: o mercado só aceita ofertas com NAV fresco. Tente de novo em instantes.");
      const [requirements, orderQuote] = await Promise.all([acceptanceRequirements(order, personaAddressCurrent), quoteOrder(order.id, personaAddressCurrent)]);
      const sellerIsPersona = requirements.seller.toLowerCase() === personaAddressCurrent.toLowerCase();
      const buyerIsPersona = requirements.buyer.toLowerCase() === personaAddressCurrent.toLowerCase();
      const expectedBuyerPays = orderQuote.buyerPays;
      const sharesRequired = order.qty;

      if (requirements.buyerBalance < expectedBuyerPays) {
        return problem(buyerIsPersona
          ? `Saldo de tUSD insuficiente: você tem ${formatUsd(requirements.buyerBalance)} e a oferta custa ${formatUsd(expectedBuyerPays)}. Use "Depositar tUSD".`
          : "O comprador que criou a oferta não tem tUSD suficiente para ela.");
      }
      if (!buyerIsPersona && requirements.buyerAllowance < expectedBuyerPays) return problem("O comprador que criou a oferta precisa autorizar o tUSD ao mercado antes do aceite.");
      if (!sellerIsPersona && requirements.shareAllowance < sharesRequired) return problem("O vendedor que criou a oferta precisa autorizar as cotas ao mercado antes do aceite.");
    } catch {
      return problem("Não conseguimos consultar o contrato. Nada foi enviado; tente de novo.");
    } finally {
      setWorking(false);
    }

    // Passos que enviam transações (cada um mostra o link no histórico).
    let orderQuote: Awaited<ReturnType<typeof quoteOrder>>;
    let approvalPlan: ReturnType<typeof acceptApprovalPlan>;
    const buying = order.side === 0;
    try {
      const [req, quote, open, market] = await Promise.all([acceptanceRequirements(order, personaAddressCurrent), quoteOrder(order.id, personaAddressCurrent), readOrdersOf(personaAddressCurrent), readMarket(orderFund, personaAddressCurrent)]);
      orderQuote = quote;
      approvalPlan = acceptApprovalPlan({ buying, fund: fundAddress(orderFund), qty: order.qty, buyerPays: quote.buyerPays, open, spreadBps: market.spreadBps, allowance: buying ? req.buyerAllowance : req.shareAllowance, nowSec: Math.floor(Date.now() / 1000) });
    } catch { return problem("Não conseguimos consultar o contrato. Nada foi enviado; tente de novo."); }
    if (approvalPlan.needsApproval) {
      const approval = await runAction(buying ? "usdApprove" : "fundApprove", { amount: approvalPlan.required }, buying ? "Autorizando tUSD…" : "Autorizando cotas…", orderFund, "Autorização confirmada (passo 1 de 2). Enviando aceite…");
      if (!approval.ok) return fail("A autorização não foi concluída. Veja o resultado da transação e tente de novo.");
    }
    accepting.current = guided;
    try {
      const accepted = await runAction("accept", { id: order.id, maxBuyerPays: orderQuote.buyerPays, minSellerReceives: orderQuote.sellerReceives }, "Enviando aceite…", orderFund);
      if (!accepted.ok || accepted.response.refused.length) fail("O aceite não foi concluído. Veja o resultado da transação na tela.");
      else if (guided) reportTour({ step, name: "market-accepted" });
    } finally {
      accepting.current = false;
    }
  }

  async function cancelOrder(order: MarketOrder, orderFund: number) {
    setActionTarget(`${orderFund}:${order.id}`);
    await runAction("cancel", { id: order.id }, "Enviando…", orderFund);
  }

  const isFundedBuyer = !selectedOrder || !currentQuote || (selectedOrder.side === 0 ? data?.usdBalance ?? 0n : 0n) >= currentQuote.buyerPays;

  const split = splitOffers(visibleOffers.map((item) => ({ ...item, status: item.order.status })));
  const tabOffers = split[tab];
  const pinnedOffers = visibleOffers.filter((item) => isGuided(item.order, item.fundIndex) || (actionTarget === `${item.fundIndex}:${item.order.id}` && Boolean(result || phase)));
  const shownOffers = [...pinnedOffers.filter((pinned) => !tabOffers.some((item) => item.fundIndex === pinned.fundIndex && item.order.id === pinned.order.id)), ...tabOffers];
  const feedback = <>{phase && <p role="status" className="mercado-fase">{phase}</p>}{result && <section aria-live="polite"><h2 className="text-base font-semibold">Resultado da transação</h2><p>{result.text}</p>{result.refusal && <p className="font-mono text-sm">SettlementRefused · {explain(result.refusal.code, result.refusal.data).name}</p>}</section>}<TxLinks entries={txLog.entries} title="Transações desta sessão" /></>;
  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-sm text-muted-foreground">Mercado secundário · cotações do contrato</span>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold">Mercado</h1>
            <NavEvidencia fund={fund} persona={session.persona} />
          </div>
        </div>
        {data && (
          <div className="min-w-0 max-w-full [&_[data-slot=badge]]:shrink [&_[data-slot=badge]]:flex-wrap [&_[data-slot=badge]]:whitespace-normal">
          <SeloEstado estado={data.nav.fresh ? "permitido" : "desatualizado"}>
            <Termo nome="Cotação de tela">NAV vigente do contrato, apresentado como referência de preço.</Termo>
            {" "}{funds.find((item) => item.index === fund)?.symbol} · <Valor inline tipo="transacao" usd6={data.nav.usd6} tusd={formatUsd(data.nav.usd6)} /> · {navSource}
          </SeloEstado>
          </div>
        )}
      </div>
      <BlocoComoLer>Aqui as pessoas negociam cotas. O contrato calcula o valor bruto, as taxas e o total na liquidação. {data ? `Preço até ±${(Number(data.bandBps) / 100).toLocaleString("pt-BR")}% do NAV (cotação de tela).` : "Preço dentro da faixa em torno do NAV (cotação de tela)."} Só carteiras aprovadas ofertam e aceitam.</BlocoComoLer>
      {snapshot.loading && !data && (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[2fr_1fr]">
          <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-busy="true">
            <div className="sk" style={{ height: 32 }} />
            <div className="sk" style={{ height: 200 }} />
          </section>
          <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-busy="true">
            <div className="sk" style={{ height: 32 }} />
            <div className="sk" style={{ height: 240 }} />
          </section>
        </div>
      )}
      {Boolean(snapshot.error) && !snapshot.data && (
        <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5">
          <BannerRede />
          <p role="alert">{String(snapshot.error)}</p>
          <button className="min-h-11 rounded-md border border-border px-4 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" onClick={() => void snapshot.reload()}>Tentar de novo</button>
        </section>
      )}
      {allMarkets.data?.filter((item) => item.error).map((item) => (
        <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" role="alert" key={item.index}>
          <b>{item.symbol} indisponível</b>
          <p>Falha ao carregar as ofertas deste fundo: {String(item.error)}</p>
        </section>
      ))}
      {data && (
        <>
          {!data.nav.fresh && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border-subtle)] bg-card p-4 text-sm" role="status">
              <SeloEstado estado="desatualizado">NAV desatualizado</SeloEstado>
              <span>A última leitura tem {navAgeSeconds.toLocaleString("pt-BR")} s. Aceites estão desabilitados até o contrato reportar uma cotação fresca.</span>
            </div>
          )}
          <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="ofertas-titulo">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold" id="ofertas-titulo">Ofertas</h2>
              </div>
              <div className="mt-4 flex gap-2" role="tablist" aria-label="Estado das ofertas">
                <Button type="button" role="tab" aria-selected={tab === "open"} variant={tab === "open" ? "default" : "outline"} onClick={() => setTab("open")}>Abertas</Button>
                <Button type="button" role="tab" aria-selected={tab === "history"} variant={tab === "history" ? "default" : "outline"} onClick={() => setTab("history")}>Histórico</Button>
              </div>
              {allMarkets.loading && !allMarkets.data ? <p>Consultando ofertas dos fundos…</p> : shownOffers.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nenhuma oferta.</p> : <div className="mt-4 grid gap-3">
                {shownOffers.map(({ order, fundIndex, fundSymbol }) => <OfferCard key={`${fundIndex}-${order.id}`} order={order} fundSymbol={fundSymbol}
                  market={fund === fundIndex && data ? data : allMarkets.data?.find((item) => item.index === fundIndex)?.snapshot}
                  selected={fund === fundIndex && selectedOrder?.id === order.id} persona={session.persona}
                  onSelect={() => { setFund(fundIndex); setSelectedId(order.id); window.requestAnimationFrame(() => document.getElementById("painel-calculo")?.scrollIntoView({ block: "nearest", behavior: "smooth" })); }}
                  onAccept={() => { setFund(fundIndex); setSelectedId(order.id); void acceptOrder(order, fundIndex); }}
                  onCancel={() => { setFund(fundIndex); setSelectedId(order.id); void cancelOrder(order, fundIndex); }}
                  disabled={working || !navFreshFor(fundIndex)} disabledReason={working ? "Aguarde a operação em andamento." : !navFreshFor(fundIndex) ? "NAV desatualizado; aguarde uma cotação atualizada." : undefined}
                  guided={isGuided(order, fundIndex)} feedback={actionTarget === `${fundIndex}:${order.id}` ? feedback : undefined} />)}
              </div>}
            </section>
            <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-4">
              <QuotePanel fund={fund} order={selectedOrder} quote={currentQuote} snapshot={data} penalty={penalty.error ? "Não foi possível consultar a regra de penalidade." : currentPenalty ?? "Consultando…"} />
              {Boolean(quote.error) && selectedOrder && (
                <p role="alert">Não foi possível ler a cotação: {String(quote.error)}</p>
              )}
              {selectedOrder?.side === 0
                && selectedOrder.maker.toLowerCase() !== personaAddressCurrent.toLowerCase()
                && !isFundedBuyer && (
                  <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5">
                    <h2 className="text-base font-semibold">Saldo de tUSD insuficiente</h2>
                    <p>Saldo atual: <Valor inline tipo="transacao" usd6={data.usdBalance} tusd={formatUsd(data.usdBalance)} /> · cotação do comprador: <Valor inline tipo="transacao" usd6={currentQuote?.buyerPays ?? 0n} tusd={formatUsd(currentQuote?.buyerPays ?? 0n)} />.</p>
                    <button className="min-h-11 rounded-md border border-border px-4 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" disabled={working} onClick={() => { setActionTarget("form"); void runAction("faucet"); }}>
                      Depositar tUSD
                    </button>
                  </section>
                )}
              <section className="min-w-0 rounded-md border border-[var(--border-subtle)] bg-card p-5" aria-labelledby="nova-oferta">
                <h2 className="text-base font-semibold" id="nova-oferta">Criar oferta de {side === "sell" ? "venda" : "compra"}</h2>
                <form className="mt-4 flex flex-col gap-4" onSubmit={(event) => void createOffer(event)}>
                  <div className="flex min-w-0 flex-col gap-2">
                    <Label htmlFor="offer-fund">Fundo da nova oferta</Label>
                    <IconeFundo fundo={offerFund} />
                    <select className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id="offer-fund" value={offerFund} onChange={(event) => setOfferFund(Number(event.target.value))}>{funds.map((item) => <option key={item.index} value={item.index}>{item.symbol}</option>)}</select>
                  </div>
                  <p className="text-sm" aria-live="polite" data-testid="offer-balance">
                    {offerWallet.data && offerData
                      ? <>Seu saldo: <b>{cotas(offerWallet.data.balance)} {funds.find((item) => item.index === offerFund)?.symbol}</b> ({offerWallet.data.released.toLocaleString("pt-BR")} liberadas para vender) · Saldo em caixa: <b><Valor inline tipo="transacao" usd6={offerData.usdBalance} tusd={`${formatUsd(offerData.usdBalance)}`} /></b></>
                      : "Lendo seu saldo…"}
                  </p>
                  <div className="flex min-w-0 flex-col gap-2">
                    <Label htmlFor="lado">Tipo de oferta</Label>
                    <select className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id="lado" value={side} onChange={(event) => setSide(event.target.value as "sell" | "buy")}>
                      <option value="sell">Venda</option>
                      <option value="buy">Proposta de compra</option>
                    </select>
                  </div>
                  <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-2">
                      <Label htmlFor="quantidade">Cotas</Label>
                      <Input className="h-11" id="quantidade" value={quantity} inputMode="numeric" onChange={(event) => setQuantity(event.target.value)} />
                    </div>
                    <div className="flex min-w-0 flex-col gap-2">
                      <Label htmlFor="preco">Preço por cota (US$)</Label>
                      <Input
                        className="h-11"
                        id="preco"
                        value={priceText}
                        inputMode="decimal"
                        placeholder={formatUsd(offerData?.nav.usd6 ?? 0n).replace("US$ ", "")}
                        onChange={(event) => setPriceText(event.target.value)}
                      />
                      {price !== null && <p className="text-sm text-muted-foreground"><ApoioReais usd6={price} /></p>}
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Faixa aceita {offerBand ? <><Valor inline tipo="transacao" usd6={offerBand.minimum} tusd={formatUsd(offerBand.minimum)} /> a <Valor inline tipo="transacao" usd6={offerBand.maximum} tusd={formatUsd(offerBand.maximum)} /></> : "—"}.
                    {" "}Fora dela: <span className="font-mono text-sm">PRICE_OUT_OF_BAND</span>. {offerData?.nav.fresh ? "NAV fresco." : "NAV do fundo escolhido indisponível ou desatualizado."}
                  </p>
                  {formError && <p className="text-sm text-perda" role="alert">{formError}</p>}
                  {(working || offerLoading || !offerData?.nav.fresh) && <p className="text-sm">{working ? "Aguarde a operação em andamento." : offerMarket.error || offerWalletRead.error ? "Não conseguimos consultar o contrato. Nada foi enviado; tente de novo." : offerLoading ? "Aguarde a consulta dos saldos." : "NAV desatualizado; aguarde uma cotação atualizada."}</p>}
                  <Button data-tour="market-create" size="lg" type="submit" disabled={working || offerLoading || !offerData?.nav.fresh}>{offerLoading ? (!offerMarket.loading && !offerWalletRead.loading && (offerMarket.error || offerWalletRead.error) ? "Saldo indisponível · recarregue" : "Lendo saldo…") : "Criar oferta"}</Button>
                </form>
                {actionTarget === "form" && feedback}
              </section>
            </div>
          </div>
        </>
      )}

    </Shell>
  );
}
