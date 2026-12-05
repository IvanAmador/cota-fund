"use client";
import { ApoioReais, Valor } from "@/components/Valor";
import { IconeFundo } from "@/components/IconeFundo";

import { jurisdicaoNome } from "@/lib/explain";
import { feedDetails } from "@/lib/nav-evidence";
import { Icone } from "@/components/Icone";
import { lembrarCesta } from "@/lib/cestas";
import { cotas } from "@/lib/format";
import { useAgentFund } from "@/agent/ui/AgentProvider";
import Link from "next/link";
import { Shell } from "@/components/Shell";
import { BannerRede, Esqueleto, SeloEstado } from "@/components/ui";
import { useSession } from "@/lib/session";
import { getPersona, isGuestId, personaAddress, type Persona } from "@/lib/personas";
import { identity, walletData } from "@/lib/contracts";
import { useRead } from "@/lib/hooks/useRead";
import { FUNDS } from "@/lib/funds";
import { NavEvidencia } from "@/components/NavEvidencia";
import { useFundCatalog } from "@/lib/fund-catalog";
import type { FundOption } from "@/lib/funds";
import { useCallback, useEffect, useRef, useState } from "react";
import { exportGuestKey } from "@/lib/guests";
import { depositFaucet, faucetCooldown, parseUsdInput, usdBalance, withdrawBurn } from "@/lib/contracts/usd";
import { translateContractError } from "@/lib/revert-translation";
import { MockUSDAbi } from "@/lib/contracts/f5-abi";
import { useTxLog } from "@/lib/tx-log";
import { TxLinks } from "@/components/TxLinks";
import { HistoricoCarteira } from "@/components/HistoricoCarteira";
import { costBasis, positionPnl, sumPositions } from "@/lib/portfolio-pnl";
import { useCambio } from "@/lib/cambio/context";
import { formatBrl } from "@/lib/cambio/convert";
import { eventosEmBrl, resultadoBrl } from "@/lib/portfolio-brl";
import { useCustoBrl } from "@/lib/hooks/useCustoBrl";
import { usePortfolioCost } from "@/lib/hooks/usePortfolioCost";
import { formatScaled } from "@/lib/format-price";
import { formatDuration } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const integer = (value: bigint) => value.toLocaleString("pt-BR");
const usd = (value: bigint) => `US$ ${formatScaled(value, 6, 2, 2)}`;
const signed = (value: bigint, decimals: number) => `${value < 0n ? "−" : "+"}${formatScaled(value < 0n ? -value : value, decimals, 2, 2)}`;
const pct = (value: bigint | null) => value === null ? "—" : `${signed(value, 2)}%`;
type Snapshot = Awaited<ReturnType<typeof walletData>>;
type FundResult = { fund: FundOption; snapshot: Snapshot | null; error?: unknown };
function Result({ value, percent, brl = false }: { value: bigint; percent: bigint | null; brl?: boolean }) {
  const negative = value < 0n;
  return <span className={`inline-flex flex-col items-end font-mono tabular-nums ${negative ? "text-perda" : "text-ganho"}`}><span className="inline-flex items-center gap-1"><svg aria-hidden="true" width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><path d={negative ? "M6 10L1 2h10z" : "M6 2l5 8H1z"} /></svg>{brl ? formatBrl(value, 1_000_000n) : `${value < 0n ? "-" : "+"}US$ ${formatScaled(value < 0n ? -value : value, 6, 2, 2)}`}</span><span>{pct(percent)}</span></span>;
}

function FundBlock({ fundIndex, persona, fund, snapshot, error, loading, reload }: { fundIndex: number; persona: Persona; fund: FundOption; snapshot: Snapshot | null; error?: unknown; loading: boolean; reload: () => void }) {
  const { moeda } = useCambio();
  if (loading && !snapshot) return <section className="rounded-md border border-border bg-card p-4" aria-busy="true"><div className="flex flex-wrap items-center gap-3"><h2 className="t2"><IconeFundo fundo={fund.index} /> {fund.symbol} · {fund.name}</h2><NavEvidencia fund={fundIndex} persona={persona.id} /></div><Esqueleto /></section>;
  if (!snapshot) return <section className="rounded-md border border-border bg-card p-4"><div className="flex flex-wrap items-center gap-3"><h2 className="t2"><IconeFundo fundo={fund.index} /> {fund.symbol} · {fund.name}</h2><NavEvidencia fund={fundIndex} persona={persona.id} /></div><BannerRede /><p role="alert">Falha ao ler este fundo: {String(error)}</p><Button variant="outline" onClick={reload}>Tentar de novo</Button></section>;
  const limit = snapshot.authorizedShares * BigInt(snapshot.maxBps) / 10_000n;
  const value = snapshot.nav.fresh ? snapshot.balance * snapshot.nav.usd6 : null;
  return <section className="min-w-0 rounded-md border border-border bg-card p-4">
    <div className="flex flex-wrap items-center gap-3"><h2 className="t2"><IconeFundo fundo={fund.index} /> {fund.symbol} · {fund.name}</h2><NavEvidencia fund={fundIndex} persona={persona.id} /></div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-3"><section className="min-w-0 rounded-md border border-border p-4"><h3 className="rot">Saldo</h3><div className="big">{cotas(snapshot.balance)}</div><dl className="dl"><dt>NAV por cota</dt><dd className="num">{snapshot.nav.fresh ? <Valor tipo="consulta" usd6={snapshot.nav.usd6} tusd={`${usd(snapshot.nav.usd6)}`} /> : "Indisponível"}</dd><dt>Valor ao NAV</dt><dd className="num">{value === null ? "Indisponível" : <Valor tipo="consulta" usd6={value} tusd={`${usd(value)}`} />}</dd><dt>Livres para transferir</dt><dd className="num">{cotas(snapshot.released)}</dd><dt>Em carência</dt><dd className="num">{cotas(snapshot.balance - snapshot.released)}</dd></dl><Link className="btn pri" href={`/transferir?fundo=${fundIndex}`}>Transferir cotas</Link></section>
      <section className="min-w-0 rounded-md border border-border p-4"><h3 className="rot">Limite de concentração</h3><div className="big">{snapshot.authorizedShares ? (Number(snapshot.balance * 10_000n / snapshot.authorizedShares) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "0"}%</div><p>{integer(snapshot.balance)} de {integer(snapshot.authorizedShares)} cotas autorizadas · limite {(snapshot.maxBps / 100).toLocaleString("pt-BR")}% = {cotas(limit)}</p><p>Espaço até o limite: {cotas(limit > snapshot.balance ? limit - snapshot.balance : 0n)}</p><SeloEstado estado={snapshot.balance <= limit ? "permitido" : "bloqueado"}>{snapshot.balance <= limit ? "Dentro do limite" : "Limite excedido"}</SeloEstado></section>
      <section className="min-w-0 rounded-md border border-border p-4"><h3 className="rot">Memória de cálculo do NAV</h3><SeloEstado estado={snapshot.nav.fresh ? "permitido" : "desatualizado"}>{snapshot.nav.fresh ? `Atualizado · ${new Date(snapshot.nav.timestamp * 1000).toLocaleTimeString("pt-BR")}` : "NAV desatualizado"}</SeloEstado><div className="max-w-full overflow-x-auto"><table><caption className="sr-only">Memória de cálculo do NAV</caption><thead><tr><th>Ativo/feed</th><th className="r">Valor no fundo</th></tr></thead><tbody>{snapshot.assets.map((component, index) => <tr key={`${component.feed}-${index}`}><td><Icone chave={feedDetails(component.feed, index).icon} /> {feedDetails(component.feed, index).name}<small> · peso alvo {(component.weightBps / 100).toLocaleString("pt-BR")}% · atualizado {new Date(Number(component.updatedAt) * 1000).toLocaleTimeString("pt-BR")}</small></td><td className="r num"><Valor tipo="consulta" usd6={component.valueUsd6} tusd={usd(component.valueUsd6)} /></td></tr>)}<tr><td>Caixa contábil{moeda === "tUSD" ? " (US$)" : ""}</td><td className="r num"><Valor tipo="consulta" usd6={snapshot.cashUsd6} tusd={usd(snapshot.cashUsd6)} /></td></tr><tr><td><b>PL</b> · {integer(snapshot.totalSupply)} cotas emitidas</td><td className="r num"><b><Valor tipo="consulta" usd6={snapshot.plUsd6} tusd={usd(snapshot.plUsd6)} /></b></td></tr></tbody></table></div><p className="muted sm">Exposição simulada: o fundo não detém os ativos e não há resgate.</p></section></div>
    <section className="card"><h3 className="t3">Lotes e carência</h3><p>Carência configurada: {formatDuration(snapshot.lockupSeconds)}.</p><div className="max-w-full overflow-x-auto"><table><caption className="sr-only">Lotes e carência</caption><thead><tr><th>Lote</th><th className="r">Cotas</th><th>Adquirido</th><th>Estado</th></tr></thead><tbody>{snapshot.lots.length ? snapshot.lots.map((lot, index) => { const released = Date.now() / 1000 >= Number(lot.acquiredAt) + Number(snapshot.lockupSeconds); return <tr key={`${lot.acquiredAt}-${index}`}><td>#{index + 1}</td><td className="r num">{lot.qty.toString()}</td><td>{new Date(Number(lot.acquiredAt) * 1000).toLocaleString("pt-BR")}</td><td><SeloEstado estado={released ? "permitido" : "pendente"}>{released ? "Livre" : "Em carência"}</SeloEstado></td></tr>; }) : <tr><td colSpan={4}>Nenhum lote registrado.</td></tr>}</tbody></table></div></section>
  </section>;
}

type UsdAction = "deposit" | "withdraw";
type Outcome = { action: UsdAction; state: "pending" | "success" | "error"; text: string };
const FAUCET_USD6 = 10_000_000_000n;

function UsdFeedback({ outcome, entries }: { outcome: Outcome | null; entries: ReturnType<typeof useTxLog>["entries"] }) {
  return <div className="mt-3 flex min-w-0 flex-col gap-3">
    <div aria-live="polite">{outcome && <div className="flex flex-col items-start gap-2 text-sm">
      <SeloEstado estado={outcome.state === "success" ? "permitido" : outcome.state === "pending" ? "pendente" : "bloqueado"}>{outcome.state === "success" ? "Confirmado na blockchain" : outcome.state === "pending" ? "Aguardando confirmação" : "Não concluído"}</SeloEstado>
      <p className={outcome.state === "error" ? "text-perda" : "font-medium"} role={outcome.state === "error" ? "alert" : undefined}>{outcome.text}</p>
    </div>}</div>
    <TxLinks entries={entries} title="Transação na blockchain" />
  </div>;
}

function UsdCard({ persona, onBalance, onConfirmed }: { persona: Persona; onBalance: (value: bigint | null) => void; onConfirmed: () => void }) {
  const address = personaAddress(persona.id);
  const guest = isGuestId(persona.id);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState<UsdAction | "">("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const depositLog = useTxLog();
  const withdrawLog = useTxLog();
  const [keyError, setKeyError] = useState("");
  const [key, setKey] = useState("");
  const [loadError, setLoadError] = useState("");

  const latest = useRef(0);
  // O cartão é recriado a cada persona: respostas atrasadas da anterior não atualizam a tela.
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const refresh = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const [nextBalance, nextCooldown] = await Promise.all([usdBalance(address), faucetCooldown(address)]);
      if (ticket !== latest.current || !alive.current) return;
      setBalance(nextBalance);
      onBalance(nextBalance);
      setCooldown(nextCooldown);
      setLoadError("");
    } catch (error) {
      if (ticket !== latest.current || !alive.current) return;
      setLoadError(error instanceof Error ? error.message : "Não foi possível consultar o saldo tUSD.");
    }
  }, [address, onBalance]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((current) => Math.max(0, current - 1)), 1_000);
    return () => window.clearInterval(timer);
  }, [cooldown > 0]);

  async function run(action: UsdAction, send: () => Promise<unknown>, success: string) {
    setBusy(action);
    setOutcome({ action, state: "pending", text: "Enviando a transação. Aguarde a confirmação da rede…" });
    try {
      await send();
      setOutcome({ action, state: "success", text: success });
      return true;
    } catch (error) {
      setOutcome({ action, state: "error", text: translateContractError(error, [MockUSDAbi]) });
      return false;
    } finally {
      await refresh();
      setBusy("");
      if (alive.current) onConfirmed();
    }
  }

  async function deposit() {
    depositLog.clear(); withdrawLog.clear();
    await run("deposit", () => depositFaucet(persona.id, (hash, status) => depositLog.add("Depósito de tUSD", hash, status)), `Depósito confirmado: ${usd(FAUCET_USD6)} creditados na carteira.`);
  }

  async function withdraw() {
    depositLog.clear(); withdrawLog.clear();
    const amountUsd6 = parseUsdInput(amount);
    if (amountUsd6 === null) {
      setOutcome({ action: "withdraw", state: "error", text: "Informe um valor válido em tUSD, maior que zero e com até 6 casas decimais (ex.: 1.000,50)." });
      return;
    }
    const done = await run("withdraw", () => withdrawBurn(persona.id, amountUsd6, (hash, status) => withdrawLog.add("Queima de tUSD", hash, status)), `Queima confirmada: ${usd(amountUsd6)} removidos da carteira.`);
    if (done) setAmount("");
  }

  function showKey() {
    try { setKey(exportGuestKey(address)); }
    catch (error) { setKeyError(error instanceof Error ? error.message : "Não foi possível exportar a chave."); }
  }

  const cooldownText = cooldown >= 3_600
    ? `${Math.floor(cooldown / 3_600)} h ${Math.floor((cooldown % 3_600) / 60)} min`
    : cooldown >= 60 ? `${Math.floor(cooldown / 60)} min ${cooldown % 60} s` : `${cooldown} s`;

  const valorQueima = parseUsdInput(amount);
  return <section className="card" aria-labelledby="usd-wallet">
    <h2 className="t2" id="usd-wallet"><Icone chave="tusd" /> Saldo tUSD</h2>
    <div className="big">{balance === null ? "Carregando…" : <Valor tipo="consulta" usd6={balance} tusd={`${usd(balance)}`} />}</div>
    {loadError && <p className="erro" role="alert">Erro ao ler saldo: {loadError}</p>}
    <div className="cols" style={{ marginTop: 16 }}>
      <section className="card c6" aria-labelledby="usd-deposit-title"><h3 className="t3" id="usd-deposit-title">Depositar tUSD</h3><p className="p sm">Credita tUSD na carteira, uma vez por hora.</p>
        <div className="campo"><label htmlFor="usd-deposit-amount">Valor (US$)</label><strong id="usd-deposit-amount" className="flex h-11 items-center font-mono">{formatScaled(FAUCET_USD6, 6, 2, 2)}</strong><div className="flex h-5 items-center"><ApoioReais usd6={FAUCET_USD6} /></div></div>
        <button className={`btn ${busy || cooldown > 0 ? "off" : "pri"}`} type="button" disabled={Boolean(busy || cooldown > 0)} onClick={() => void deposit()}>{busy === "deposit" ? "Depositando…" : cooldown > 0 ? `Disponível em ${cooldownText}` : "Depositar tUSD"}</button>
        <UsdFeedback outcome={outcome?.action === "deposit" ? outcome : null} entries={depositLog.entries} />
      </section>
      <section className="card c6" aria-labelledby="usd-burn-title"><h3 className="t3" id="usd-burn-title">Queimar tUSD</h3><p className="p sm">Remove tUSD da carteira. Não resgata cotas.</p>
        <div className="campo"><label htmlFor="usd-withdraw-amount">Valor (US$)</label><input id="usd-withdraw-amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="h-11" placeholder="0,00" /><div className="flex h-5 items-center">{valorQueima !== null && <ApoioReais usd6={valorQueima} />}</div></div>
        <button className={`btn ${busy || !amount ? "off" : "pri"}`} type="button" disabled={Boolean(busy || !amount)} onClick={() => void withdraw()}>{busy === "withdraw" ? "Queimando…" : "Queimar tUSD"}</button>
        <UsdFeedback outcome={outcome?.action === "withdraw" ? outcome : null} entries={withdrawLog.entries} />
      </section>
    </div>
    {guest && <section className="card" style={{ marginTop: 16 }}><h3 className="t3">Chave do investidor convidado</h3>
      <p className="p sm">Guarde esta chave em um local seguro. Se limpar os dados do navegador, a conta e a chave local serão perdidas.</p>
      <button className="btn sec" type="button" onClick={showKey}>Exportar chave</button>
      {key && <div className="campo"><label htmlFor="guest-private-key">Chave privada</label><input id="guest-private-key" readOnly value={key} onFocus={(event) => event.currentTarget.select()} /></div>}
    </section>}
    {keyError && <p className="erro" role="alert">{keyError}</p>}
    <button className="btn sec" type="button" disabled={Boolean(busy)} onClick={() => void refresh()}>Atualizar saldo</button>
  </section>;
}

export default function Carteira() {
  useAgentFund(undefined);
  const session = useSession();
  const persona = getPersona(session.persona) ?? getPersona("A")!;
  const catalog = useFundCatalog();
  const funds = catalog.data ?? FUNDS;
  const address = personaAddress(persona.id);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const confirmed = useCallback(() => setHistoryVersion((value) => value + 1), []);
  useEffect(() => { setBalance(null); setHistoryVersion(0); }, [persona.id]);
  const summary = useRead(async () => ({ key: persona.id, items: await Promise.all(funds.map(async (fund): Promise<FundResult> => {
    try { const snapshot = await walletData(fund.index, address); lembrarCesta(fund.index, snapshot.assets.map((asset) => asset.feed)); return { fund, snapshot }; }
    catch (error) { return { fund, snapshot: null, error }; }
  })) }), [persona.id, catalog.data]);
  const identityRead = useRead(async () => ({ address, value: await identity(address) }), [address]);
  const currentIdentity = identityRead.data?.address === address && !identityRead.error ? identityRead.data.value : undefined;
  const costs = usePortfolioCost(address, funds);
  const { moeda, taxaE6 } = useCambio();
  const brl = useCustoBrl(costs.byFund, costs.status === "ready", address);
  const emBrl = moeda === "BRL";
  const brlCost = (index: number, balance: bigint) => {
    if (brl.status !== "ready") return null;
    const events = brl.byFund[index];
    if (!events) return null;
    const converted = eventosEmBrl(events, brl.taxas);
    return converted ? costBasis(converted, balance) : null;
  };
  const items = summary.data?.key === persona.id ? summary.data.items : [];
  const reloadSummary = summary.reload;
  useEffect(() => {
    const now = Date.now();
    const releases = items.flatMap(({ snapshot }) => snapshot ? snapshot.lots.map((lot) => Number(lot.acquiredAt + snapshot.lockupSeconds) * 1000).filter((time) => time > now) : []);
    if (!releases.length) return;
    const timer = window.setTimeout(() => void reloadSummary(), Math.min(Math.min(...releases) - now + 1000, 2147483647));
    return () => window.clearTimeout(timer);
  }, [items, reloadSummary]);
  const fresh = items.filter((item) => item.snapshot?.nav.fresh);
  const excluded = items.filter((item) => !item.snapshot?.nav.fresh);
  const totalValue = fresh.reduce((sum, item) => sum + item.snapshot!.balance * item.snapshot!.nav.usd6, 0n);
  const failed = costs.status === "error" || costs.failedFunds.length > 0;
  const costLoading = costs.status === "idle" || costs.status === "loading";
  const totalPnl = sumPositions(fresh.filter((item) => !costs.failedFunds.includes(item.fund.index)).map(({ fund, snapshot }) => positionPnl(snapshot!.balance, snapshot!.nav.usd6, costBasis(costs.byFund[fund.index] ?? [], snapshot!.balance))));
  const brlCosts = fresh.map(({ fund, snapshot }) => brlCost(fund.index, snapshot!.balance));
  const totalCustoBrl = brl.status === "ready" && brlCosts.every(cost => cost !== null) ? brlCosts.reduce<bigint>((sum, cost) => sum + cost!.costUsd6, 0n) : null;
  const totalBrl = taxaE6 !== null && brlCosts.every(cost => cost !== null) ? sumPositions(fresh.map(({ snapshot }, index) => resultadoBrl(snapshot!.balance, snapshot!.nav.usd6, taxaE6, brlCosts[index]!))) : null;
  const brlUnavailable = <span>Indisponível em R$ <Button variant="outline" onClick={brl.retry}>Tentar de novo</Button></span>;
  const allocation = fresh.map(({ fund, snapshot }, index) => ({ fund, value: snapshot!.balance * snapshot!.nav.usd6, color: ["var(--primary)", "var(--estado-permitido)", "var(--estado-pendente)"][index % 3] }));
  const weight = (value: bigint) => totalValue > 0n ? Number(value * 1000n / totalValue) / 10 : 0;
  const retry = <Button variant="outline" onClick={costs.retry}>Tentar de novo</Button>;
  return <Shell><div className="flex min-w-0 flex-col gap-5">
    <div className="nomep"><img className="av m" src={persona.avatar} alt="" /><div><span className="rot">Carteira · todos os fundos</span><h1 className="t1">Carteira de {persona.completo}</h1></div></div>
    <section className="rounded-md border border-border bg-card p-4" aria-label="Situação da carteira">
      {currentIdentity ? <><SeloEstado estado={currentIdentity.frozen || !currentIdentity.approved ? "bloqueado" : "permitido"}>{currentIdentity.frozen ? "Congelada" : currentIdentity.approved ? "Aprovada" : "Revogada ou não aprovada"}</SeloEstado><p>Jurisdição: {jurisdicaoNome(currentIdentity.jurisdiction)}. {currentIdentity.frozen ? "Peça ao emissor para descongelar a carteira." : currentIdentity.approved ? "A aprovação está ativa; cada fundo verifica sua jurisdição." : "Peça ao emissor para aprovar a carteira."}</p></> : <p>{identityRead.error ? "Não foi possível consultar a situação da carteira." : "Consultando situação da carteira…"}</p>}
    </section>
    <section aria-label="Resumo da carteira" className="grid min-w-0 grid-cols-1 rounded-md border border-border bg-card sm:grid-cols-2 lg:grid-cols-4">
      <div className="min-w-0 border-b border-border p-5 lg:border-r lg:border-b-0"><p className="text-sm text-muted-foreground">Valor das cotas ao NAV</p><p className="font-mono text-2xl tabular-nums">{summary.loading && items.length === 0 ? "Carregando…" : fresh.length === 0 ? "Indisponível" : <><Valor tipo="consulta" usd6={totalValue} tusd={`${usd(totalValue)}`} />{excluded.length ? " · parcial" : ""}</>}</p>{costLoading ? <Skeleton className="h-5 w-36" /> : failed ? <div>P&amp;L indisponível {retry}</div> : <div className="flex flex-wrap items-center gap-2 text-sm">{emBrl ? totalBrl ? <Result brl value={totalBrl.pnlUsd6} percent={totalBrl.pctBps} /> : brlUnavailable : <Result value={totalPnl.pnlUsd6} percent={totalPnl.pctBps} />}<span className="text-muted-foreground">desde a compra{(totalPnl.partial || items.some(x => x.snapshot && !costs.failedFunds.includes(x.fund.index) && costBasis(costs.byFund[x.fund.index] ?? [], x.snapshot.balance).partial)) ? " · parcial" : ""}</span></div>}{excluded.length > 0 && <p className="text-sm text-muted-foreground">NAV indisponível, fora das somas: {excluded.map(x => x.fund.symbol).join(", ")}</p>}</div>
      <div className="border-b border-border p-5 lg:border-r lg:border-b-0"><p className="text-sm text-muted-foreground">Custo total das cotas</p>{costLoading ? <Skeleton className="h-6 w-32" /> : failed ? <div>P&amp;L indisponível {retry}</div> : <div className="font-mono text-xl tabular-nums">{emBrl ? totalCustoBrl !== null ? formatBrl(totalCustoBrl, 1_000_000n) : brlUnavailable : `${usd(totalPnl.costUsd6)}`}{(totalPnl.partial || items.some(x => x.snapshot && !costs.failedFunds.includes(x.fund.index) && costBasis(costs.byFund[x.fund.index] ?? [], x.snapshot.balance).partial)) ? " · parcial" : ""}</div>}</div>
      <div className="border-b border-border p-5 sm:border-b-0 lg:border-r"><p className="text-sm text-muted-foreground">Saldo em tUSD</p><p className="font-mono text-xl tabular-nums">{balance === null ? "—" : <Valor tipo="consulta" usd6={balance} tusd={usd(balance)} />}</p></div>
      <div className="p-5"><p className="text-sm text-muted-foreground">Fundos com cotas</p><p className="font-mono text-xl tabular-nums">{summary.loading && items.length === 0 ? "—" : items.filter(x => x.snapshot && x.snapshot.balance > 0n).length}</p></div>
    </section>
    <section className="min-w-0 rounded-md border border-border bg-card p-5" aria-label="Alocação por fundo"><div className="flex flex-wrap justify-between gap-2"><h2 className="text-base font-semibold">Alocação por fundo</h2><p className="text-sm text-muted-foreground">Peso sobre o valor das cotas, sem contar o saldo em tUSD</p></div><div className="my-4 flex h-3 overflow-hidden rounded-sm" role="img" aria-label={allocation.length ? allocation.map(x => `${x.fund.symbol} ${weight(x.value).toLocaleString("pt-BR", { minimumFractionDigits: 1 })}%`).join(", ") : "Sem valores disponíveis para alocação"}>{allocation.map(x => <span key={x.fund.index} style={{ width: `${weight(x.value)}%`, backgroundColor: x.color }} />)}</div><div className="flex flex-wrap gap-5">{allocation.map(x => <span key={x.fund.index} className="inline-flex items-center gap-2 font-mono text-sm tabular-nums"><span aria-hidden="true" className="size-2.5 rounded-sm" style={{ backgroundColor: x.color }} />{x.fund.symbol} {totalValue === 0n ? "Sem cotas" : `${weight(x.value).toLocaleString("pt-BR", { minimumFractionDigits: 1 })}%`}</span>)}</div></section>
    <section className="min-w-0 rounded-md border border-border bg-card"><h2 className="p-4 text-base font-semibold">Posições</h2><div className="hidden min-w-0 overflow-x-auto lg:block"><Table className="w-full [&_td]:px-2 [&_th]:px-2 [&_th]:whitespace-normal"><caption className="sr-only">Posições por fundo, custo médio e resultado</caption><TableHeader><TableRow>{["Fundo", "Cotas", "Custo médio", "NAV atual", emBrl ? "Valor" : "Valor (US$)", "Resultado", "Desde a emissão", "Carência", "Ações"].map((label, i) => <TableHead key={label} className={i > 0 && i < 7 ? "text-right" : ""}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>{items.map(({ fund, snapshot, error }) => {
      const cost = snapshot ? costBasis(costs.byFund[fund.index] ?? [], snapshot.balance) : null;
      const pnl = snapshot && cost && snapshot.nav.fresh ? positionPnl(snapshot.balance, snapshot.nav.usd6, cost) : null;
      const historicalCost = snapshot ? brlCost(fund.index, snapshot.balance) : null;
      const historicalPnl = snapshot && historicalCost && snapshot.nav.fresh && taxaE6 !== null ? resultadoBrl(snapshot.balance, snapshot.nav.usd6, taxaE6, historicalCost) : null;
      const costError = costs.status === "error" || costs.failedFunds.includes(fund.index);
      const emission = snapshot && snapshot.nav.fresh && snapshot.initialNavUsd6 > 0n ? (snapshot.nav.usd6 - snapshot.initialNavUsd6) * 10000n / snapshot.initialNavUsd6 : null;
      const numeric = "text-right font-mono tabular-nums";
      return <TableRow key={fund.index}><TableCell><div><IconeFundo fundo={fund.index} /> {fund.name}</div><div className="font-mono text-muted-foreground">{fund.symbol}</div></TableCell><TableCell className={numeric}>{snapshot ? integer(snapshot.balance) : "—"}</TableCell><TableCell className={numeric}>{!snapshot ? "—" : snapshot.balance === 0n ? "—" : costLoading ? <Skeleton className="ml-auto h-5 w-20" /> : costError ? <span>P&amp;L indisponível {retry}</span> : <>{emBrl ? !historicalCost ? brlUnavailable : historicalCost.avgCostUsd6 === null ? "—" : formatBrl(historicalCost.avgCostUsd6, 1_000_000n) : cost?.avgCostUsd6 === null ? "—" : usd(cost!.avgCostUsd6!)} {cost?.partial && <Badge variant="pendente">custo parcial</Badge>}</>}</TableCell><TableCell className={numeric}>{snapshot?.nav.fresh ? <Valor tipo="consulta" usd6={snapshot.nav.usd6} tusd={usd(snapshot.nav.usd6)} /> : "Indisponível"}</TableCell><TableCell className={numeric}>{!snapshot?.nav.fresh ? "Indisponível" : snapshot.balance === 0n ? "—" : <Valor tipo="consulta" usd6={snapshot.balance * snapshot.nav.usd6} tusd={usd(snapshot.balance * snapshot.nav.usd6)} />}</TableCell><TableCell className={numeric}>{!snapshot?.nav.fresh ? "Indisponível" : snapshot.balance === 0n ? "—" : costLoading ? <Skeleton className="ml-auto h-5 w-20" /> : costError ? <span>P&amp;L indisponível {retry}</span> : emBrl ? historicalPnl ? <Result brl value={historicalPnl.pnlUsd6} percent={historicalPnl.pctBps} /> : brlUnavailable : pnl && <Result value={pnl.pnlUsd6} percent={pnl.pctBps} />}</TableCell><TableCell className={numeric}>{pct(emission)}</TableCell><TableCell>{snapshot && snapshot.balance > 0n ? <SeloEstado estado={snapshot.released >= snapshot.balance ? "permitido" : "pendente"}>{snapshot.released >= snapshot.balance ? "Liberada" : `Libera em ${formatDuration(snapshot.nextRelease)}`}</SeloEstado> : "—"}</TableCell><TableCell>{snapshot && snapshot.balance > 0n ? <Button asChild variant="outline"><Link href={`/transferir?fundo=${fund.index}`}>Transferir</Link></Button> : "—"}</TableCell></TableRow>;
    })}</TableBody></Table></div><div className="grid gap-3 p-4 md:grid-cols-2 lg:hidden">{items.map(({ fund, snapshot }) => {
      const cost = snapshot ? costBasis(costs.byFund[fund.index] ?? [], snapshot.balance) : null;
      const pnl = snapshot && cost && snapshot.nav.fresh ? positionPnl(snapshot.balance, snapshot.nav.usd6, cost) : null;
      const historicalCost = snapshot ? brlCost(fund.index, snapshot.balance) : null;
      const historicalPnl = snapshot && historicalCost && snapshot.nav.fresh && taxaE6 !== null ? resultadoBrl(snapshot.balance, snapshot.nav.usd6, taxaE6, historicalCost) : null;
      const costError = costs.status === "error" || costs.failedFunds.includes(fund.index);
      const emission = snapshot && snapshot.nav.fresh && snapshot.initialNavUsd6 > 0n ? (snapshot.nav.usd6 - snapshot.initialNavUsd6) * 10000n / snapshot.initialNavUsd6 : null;
      return <article key={fund.index} className="min-w-0 rounded-md border border-border p-4"><h3 className="font-semibold"><IconeFundo fundo={fund.index} /> {fund.symbol} · {fund.name}</h3><dl className="mt-3 grid grid-cols-2 gap-2 text-sm"><dt>Cotas</dt><dd>{snapshot ? integer(snapshot.balance) : "Indisponível"}</dd><dt>Custo médio</dt><dd>{snapshot?.balance === 0n ? "—" : costLoading ? "Carregando…" : !snapshot || costError ? "Indisponível" : emBrl ? !historicalCost ? brlUnavailable : historicalCost.avgCostUsd6 === null ? "—" : `${formatBrl(historicalCost.avgCostUsd6, 1_000_000n)}${historicalCost.partial ? " · parcial" : ""}` : cost?.avgCostUsd6 == null ? "Indisponível" : `${usd(cost.avgCostUsd6)}${cost.partial ? " · parcial" : ""}`}</dd><dt>NAV atual</dt><dd>{snapshot?.nav.fresh ? <Valor tipo="consulta" usd6={snapshot.nav.usd6} tusd={`${usd(snapshot.nav.usd6)}`} /> : "Indisponível"}</dd><dt>Valor</dt><dd>{snapshot?.balance === 0n ? "—" : snapshot?.nav.fresh ? <Valor tipo="consulta" usd6={snapshot.balance * snapshot.nav.usd6} tusd={`${usd(snapshot.balance * snapshot.nav.usd6)}`} /> : "Indisponível"}</dd><dt>Resultado</dt><dd>{snapshot?.balance === 0n ? "—" : costLoading ? "Carregando…" : pnl && !costError ? emBrl ? historicalPnl ? <Result brl value={historicalPnl.pnlUsd6} percent={historicalPnl.pctBps} /> : brlUnavailable : <Result value={pnl.pnlUsd6} percent={pnl.pctBps} /> : "Indisponível"}</dd><dt>Desde a emissão</dt><dd>{pct(emission)}</dd><dt>Carência</dt><dd>{snapshot?.balance === 0n ? "—" : snapshot ? snapshot.released >= snapshot.balance ? "Liberada" : `Libera em ${formatDuration(snapshot.nextRelease)}` : "Indisponível"}</dd></dl>{snapshot && snapshot.balance > 0n && <Button asChild variant="outline" className="mt-3"><Link href={`/transferir?fundo=${fund.index}`}>Transferir</Link></Button>}</article>;
    })}</div><p className="border-t border-border p-4 text-sm text-muted-foreground">{emBrl && "Inclui a variação do câmbio desde cada compra (fechamento do dia). "}Custo médio calculado de subscrições e compras no mercado. Cotas recebidas por transferência direta não têm preço registrado e ficam fora do custo; nesse caso o fundo mostra “custo parcial”. “Desde a emissão” compara o NAV atual com o valor inicial da cota e mede o fundo, não o seu resultado.</p></section>
    <UsdCard key={persona.id} persona={persona} onBalance={setBalance} onConfirmed={confirmed} />
    <section className="min-w-0"><h2 className="mb-3 text-lg font-semibold">Detalhe por fundo</h2><div className="flex flex-col gap-3">{funds.map((fund, index) => { const item = items.find(x => x.fund.index === fund.index); return <details key={fund.index} open={index === 0 ? true : undefined} className="min-w-0 rounded-md border border-border bg-card"><summary className="cursor-pointer p-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"><IconeFundo fundo={fund.index} /> {fund.symbol} · {fund.name}</summary><div className="min-w-0 p-4"><FundBlock fundIndex={fund.index} persona={persona} fund={fund} snapshot={item?.snapshot ?? null} error={item?.error} loading={summary.loading} reload={() => void summary.reload()} /></div></details>; })}</div></section>
    <HistoricoCarteira address={address} funds={funds} version={historyVersion} />
  </div></Shell>;
}
