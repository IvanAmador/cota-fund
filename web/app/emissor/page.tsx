"use client";
import { Valor } from "@/components/Valor";
import { IconeFundo } from "@/components/IconeFundo";

import { operatorFetch } from "@/lib/operator-fetch";
import { OperatorToken } from "@/components/OperatorToken";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseAbi, parseAbiItem, type Address } from "viem";
import { Shell } from "@/components/Shell";
import { PERSONAS, personaAddress, type PersonaId } from "@/lib/personas";
import { listRegisteredGuests, totalShares } from "@/lib/contracts/identity";
import { issuerRemovalDeps, removalConfirmText, removeInvestor } from "@/lib/remove-investor";
import { useSession } from "@/lib/session";
import { guestId, listGuests } from "@/lib/guests";
import { contractAddress, fundAddress, publicClient } from "@/lib/contracts/clients";
import { AttestationAbi, FundNavReadAbi, FundFactoryAbi, FundReadAbi, IdentityRegistryAbi, JurisdictionModuleAbi, LockupModuleAbi, MaxBalanceModuleAbi } from "@/lib/contracts/f5-abi";
import { formatDuration } from "@/lib/format";
import { navAssetRows } from "@/lib/nav-evidence";
import { NavAssets } from "@/components/NavAssets";
import { lembrarCesta } from "@/lib/cestas";
import { NavEvidencia } from "@/components/NavEvidencia";
import { issuerDoneMessage } from "@/lib/issuer-labels";
import type { IssuerAction } from "@/lib/issuer-request";
import { formatUsd6 } from "@/lib/subscribe-view";
import { FUNDS } from "@/lib/funds";
import { renewSimulatedFeedsIfStale, reportOracleTxs } from "@/lib/auto-renew";
import { collectLogs } from "@/lib/logs";
import { useTxLog } from "@/lib/tx-log";
import { TxLinks } from "@/components/TxLinks";
import { CriarFundo, type CreateFundPayload } from "@/components/CriarFundo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BlocoComoLer, SeloEstado, Termo } from "@/components/ui";
import { chain } from "@/lib/chain";
import { createLatest } from "@/lib/latest-request";
import { invalidateFundCatalog, useFundCatalog } from "@/lib/fund-catalog";

interface InvestorRow {
  id: string;
  address: Address;
  name: string;
  avatar?: string;
  guest: boolean;
  jurisdiction: number;
  balance: bigint;
  approved: boolean;
  frozen: boolean;
  releaseIn: bigint;
}
interface FundRow {
  index: number;
  symbol: string;
  name: string;
  token: `0x${string}`;
  fundNav: `0x${string}`;
  chainlinkNav: { usd6: bigint; fresh: boolean };
  routerSource: number;
  supply: bigint;
  authorized: bigint;
  plUsd6: bigint;
  cashUsd6: bigint;
  physicalCashUsd6: bigint;
  feeds: { address: `0x${string}`; allowed: boolean; decimals: number; maxAge: bigint; fresh: boolean; price: bigint; weightBps: number; valueUsd6: bigint; feed: `0x${string}`; qty: bigint; updatedAt: bigint }[];
}
interface AllowedFeedRow {
  address: `0x${string}`;
  allowed: boolean;
  decimals: number;
  maxAge: bigint;
}

const NavReadAbi = parseAbi(["function navWithSource() view returns (uint256 usd6,uint64 ts,bool fresh,uint8 source)"]);
const FeedSetEvent = parseAbiItem("event FeedSet(address indexed feed,uint8 decimals,uint64 maxAge)");

const ACTION_VERBS = { approve: "Aprovar", revoke: "Revogar", freeze: "Congelar", unfreeze: "Descongelar" } as const;

export default function Emissor() {
  const [fund, setFund] = useState(0);
  const [rows, setRows] = useState<InvestorRow[]>([]);
  const [funds, setFunds] = useState<FundRow[]>([]);
  const [allowedFeeds, setAllowedFeeds] = useState<AllowedFeedRow[]>([]);
  const [attestation, setAttestation] = useState({ max: 0n, validUntil: 0n, valid: false, supply: 0n, issuerLabel: "", attestedAt: 0n });
  const [parameters, setParameters] = useState({ maxBps: 1000, lockup: 180, br: true, pt: true, us: false });
  const [readParameters, setReadParameters] = useState(parameters);
  const [loadedFund, setLoadedFund] = useState<number | null>(null);
  const latest = useRef(createLatest());
  const currentFund = useRef(fund);
  if (currentFund.current !== fund) { currentFund.current = fund; latest.current(); }
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [messageCard, setMessageCard] = useState("global");
  const [createError, setCreateError] = useState("");
  const txLog = useTxLog();
  const session = useSession();
  const [createdFund, setCreatedFund] = useState<{ index: number; token: string; symbol: string } | null>(null);
  const catalog = useFundCatalog();
  const menuFunds = catalog.data ?? FUNDS;
  const selectedToken = fundAddress(fund);

  const reload = useCallback(async () => {
    if (currentFund.current !== fund) return;
    const current = latest.current();
    setLoadedFund(null);
    setLoading(true);
    try {
      const client = publicClient();
      const personaRows = PERSONAS.map((persona) => ({ id: persona.id, address: personaAddress(persona.id), name: persona.completo, avatar: persona.avatar, guest: false }));
      const localGuests = listGuests();
      const guestRows = (await listRegisteredGuests()).map((address) => {
        const local = localGuests.find((guest) => guest.address.toLowerCase() === address.toLowerCase());
        return { id: address, address, name: local?.name ?? `${address.slice(0, 6)}…${address.slice(-4)}`, guest: true };
      });
      const investors = [...personaRows, ...guestRows];
      const investorData = await Promise.all(investors.map(async (investor) => {
        const { address } = investor;
        const [jurisdiction, balance, approved, frozen, releaseIn] = await Promise.all([
          client.readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "jurisdictionOf", args: [address] }),
          client.readContract({ address: selectedToken, abi: FundReadAbi, functionName: "balanceOf", args: [address] }),
          client.readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isApproved", args: [address] }),
          client.readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isFrozen", args: [address] }),
          client.readContract({ address: contractAddress(`fund${fund}_lockup`), abi: LockupModuleAbi, functionName: "nextReleaseIn", args: [address] }),
        ]);
        return { ...investor, jurisdiction: Number(jurisdiction), balance, approved, frozen, releaseIn };
      }));
      if (!current()) return;
      setRows(investorData);
      const attestationAddress = contractAddress(`fund${fund}_attestation`);
      const [max, validUntil, valid, supply, maxBps, lockup, allowedBr, allowedPt, allowedUs, count, issuerLabel, attestedAt] = await Promise.all([
        client.readContract({ address: attestationAddress, abi: AttestationAbi, functionName: "maxValueUsd6" }),
        client.readContract({ address: attestationAddress, abi: AttestationAbi, functionName: "validUntil" }),
        client.readContract({ address: attestationAddress, abi: AttestationAbi, functionName: "valid" }),
        client.readContract({ address: selectedToken, abi: FundReadAbi, functionName: "totalSupply" }),
        client.readContract({ address: contractAddress(`fund${fund}_maxBalance`), abi: MaxBalanceModuleAbi, functionName: "maxBps" }),
        client.readContract({ address: contractAddress(`fund${fund}_lockup`), abi: LockupModuleAbi, functionName: "lockupSeconds" }),
        client.readContract({ address: contractAddress(`fund${fund}_jurisdiction`), abi: JurisdictionModuleAbi, functionName: "allowed", args: [1] }),
        client.readContract({ address: contractAddress(`fund${fund}_jurisdiction`), abi: JurisdictionModuleAbi, functionName: "allowed", args: [2] }),
        client.readContract({ address: contractAddress(`fund${fund}_jurisdiction`), abi: JurisdictionModuleAbi, functionName: "allowed", args: [9] }),
        client.readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "fundCount" }),
        client.readContract({ address: attestationAddress, abi: parseAbi(["function issuerLabel() view returns (string)"]), functionName: "issuerLabel" }),
        client.readContract({ address: attestationAddress, abi: AttestationAbi, functionName: "attestedAt" }),
      ]);
      if (!current()) return;
      setAttestation({ max, validUntil, valid, supply, issuerLabel, attestedAt });
      const values = { maxBps: Number(maxBps), lockup: Number(lockup), br: allowedBr, pt: allowedPt, us: allowedUs };
      setParameters(values); setReadParameters(values);

      const fundData = await Promise.all(Array.from({ length: Number(count) }, async (_, index) => {
        const deployed = await client.readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "fundAt", args: [BigInt(index)] });
        const fundContracts = deployed as unknown as { token: `0x${string}`; fundNav: `0x${string}` };
        const components = await client.readContract({ address: fundContracts.fundNav, abi: FundNavReadAbi, functionName: "assets" });
        lembrarCesta(index, components.map((component) => component.feed));
        const feeds = await Promise.all(components.map(async (component) => {
          const info = await client.readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "feedInfo", args: [component.feed] });
          return { feed: component.feed, qty: component.qty, updatedAt: component.updatedAt, address: component.feed, allowed: info[0], decimals: Number(info[1]), maxAge: BigInt(info[2]), fresh: component.fresh, price: BigInt(component.price), weightBps: component.weightBps, valueUsd6: component.valueUsd6 };
        }));
        const routerAddress = contractAddress(`fund${index}_router`);
        const [chainlinkNav, routed, supply, authorized, plUsd6, cashUsd6, physicalCashUsd6] = await Promise.all([
          client.readContract({ address: fundContracts.fundNav, abi: NavReadAbi, functionName: "navWithSource" }),
          client.readContract({ address: routerAddress, abi: NavReadAbi, functionName: "navWithSource" }),
          client.readContract({ address: fundContracts.token, abi: FundReadAbi, functionName: "totalSupply" }),
          client.readContract({ address: fundContracts.fundNav, abi: FundNavReadAbi, functionName: "authorizedShares" }),
          client.readContract({ address: fundContracts.fundNav, abi: FundNavReadAbi, functionName: "plUsd6" }),
          client.readContract({ address: fundContracts.fundNav, abi: FundNavReadAbi, functionName: "cashUsd6" }),
          client.readContract({ address: fundContracts.fundNav, abi: FundNavReadAbi, functionName: "physicalCashUsd6" }),
        ]);
        const catalogItem = menuFunds.find((item) => item.index === index);
        return { index, symbol: catalogItem?.symbol ?? `Fundo ${index + 1}`, name: catalogItem?.name ?? `Fundo ${index + 1}`, token: fundContracts.token, fundNav: fundContracts.fundNav, chainlinkNav: { usd6: chainlinkNav[0], fresh: chainlinkNav[2] }, routerSource: Number(routed[3]), supply, authorized, plUsd6, cashUsd6, physicalCashUsd6, feeds };
      }));
      if (!current()) return;
      setFunds(fundData);
      const feedAddresses = new Set(fundData.flatMap((item) => item.feeds.map((feed) => feed.address.toLowerCase())));
      try {
        const configuredFeeds = await collectLogs((fromBlock, toBlock) => client.getLogs({ address: contractAddress("factory"), event: FeedSetEvent, fromBlock, toBlock }));
        for (const log of configuredFeeds) feedAddresses.add(log.args.feed!.toLowerCase());
      } catch {
        // Alguns RPCs remotos limitam consulta de eventos antigos; a cesta lida acima é o fallback.
      }
      const feedRows = await Promise.all([...feedAddresses].map(async (address) => {
        const info = await client.readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "feedInfo", args: [address as `0x${string}`] });
        return { address: address as `0x${string}`, allowed: info[0], decimals: Number(info[1]), maxAge: BigInt(info[2]) };
      }));
      if (!current()) return;
      setAllowedFeeds(feedRows.filter((feed) => feed.allowed));
      setLoadedFund(fund);
      setMessage((value) => value.startsWith("Erro de rede:") || value === "Não foi possível ler os contratos." ? "" : value);
    } catch (error) {
      if (current()) setMessage(error instanceof Error ? `Erro de rede: ${error.message}` : "Não foi possível ler os contratos.");
    } finally { if (current()) setLoading(false); }
  }, [fund, selectedToken, catalog.data]);

  useEffect(() => { void reload(); return () => { latest.current(); }; }, [reload]);

  async function issuerAction(label: string, payload: Record<string, unknown>) {
    const action = payload.action;
    const needsFund = ["attest", "setMaxBps", "setLockup", "setJurisdictionAllowed"].includes(String(action));
    const response = await operatorFetch("/api/issuer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...payload, ...(needsFund ? { fund } : {}) }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Operação recusada.");
    txLog.add(label, result.hash, "pending");
    const receipt = await publicClient().waitForTransactionReceipt({ hash: result.hash });
    txLog.add(label, result.hash, receipt.status === "success" ? "success" : "reverted");
    if (receipt.status !== "success") throw new Error("Transação revertida.");
  }

  async function perform(label: string, payload: Record<string, unknown>, card: string, target: string) {
    setMessageCard(card); setBusy(label); setMessage(""); txLog.clear();
    try { await issuerAction(label, payload); setMessage(issuerDoneMessage(payload.action as IssuerAction, target)); await reload(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Falha na operação."); }
    finally { setBusy(""); }
  }

  async function removeRow(row: InvestorRow) {
    setMessageCard("investors"); setBusy(`remove ${row.name}`); setMessage(""); txLog.clear();
    try {
      if (!window.confirm(removalConfirmText(row.name, await totalShares(row.address)))) return;
      await removeInvestor(row.address, issuerRemovalDeps((hash, status) => txLog.add(`Excluir ${row.name}`, hash, status)));
      if (session.persona === guestId(row.address)) session.setPersona("A");
      setMessage(`${row.name} foi excluído.`); await reload();
    } catch (error) {
      if (error instanceof Error && error.message === "Este investidor não está cadastrado.") {
        setRows((current) => current.filter((item) => item.address !== row.address));
        if (session.persona === guestId(row.address)) session.setPersona("A");
      }
      setMessage(error instanceof Error ? error.message : "Falha ao excluir o investidor.");
    }
    finally { setBusy(""); }
  }

  async function saveParameters() {
    if (loading || loadedFund !== fund) return;
    setMessageCard("parameters"); setBusy("parameters"); setMessage(""); txLog.clear();
    try {
      await issuerAction("Limite de concentração", { action: "setMaxBps", maxBps: parameters.maxBps });
      await issuerAction("Carência", { action: "setLockup", seconds: parameters.lockup });
      for (const [jurisdiction, allowed] of [[1, parameters.br], [2, parameters.pt], [9, parameters.us]] as const) {
        await issuerAction(`Jurisdição ${jurisdictionName(jurisdiction)} ${allowed ? "permitida" : "bloqueada"}`, { action: "setJurisdictionAllowed", jurisdiction, allowed });
      }
      setMessage("Parâmetros salvos na cadeia."); await reload();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha ao salvar parâmetros."); }
    finally { setBusy(""); }
  }

  async function renewAttestation() {
    const validUntil = Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60;
    await perform("Renovação da atestação", { action: "attest", valueUsd6: "100000000000", validUntil }, "attestation", menuFunds.find((item) => item.index === fund)?.symbol ?? "fundo");
  }

  const knownFeedNames = ["ETH/USD", "BTC/USD", "LINK/USD", "wstETH/USD", "cbETH/USD"];
  const feedName = (address: string) => {
    const position = allowedFeeds.findIndex((feed) => feed.address.toLowerCase() === address.toLowerCase());
    return knownFeedNames[position] ?? `Ativo ${position + 1}`;
  };
  async function renewFeeds() {
    setMessageCard("funds"); setBusy("renew-feeds"); txLog.clear();
    try {
      const response = await operatorFetch("/api/oracle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "renewFallback" }) });
      const result = await response.json();
      reportOracleTxs(result, (label, hash) => txLog.add(label, hash));
      if (!response.ok) throw new Error(result.error ?? "A renovação foi recusada.");
      setCreateError("");
      setMessage("Feeds simulados e fallback renovados. Tente criar o fundo de novo.");
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Falha ao renovar os feeds.");
    } finally {
      setBusy("");
    }
  }

  async function createFund(payload: CreateFundPayload): Promise<boolean> {
    setMessageCard("funds"); setBusy("create-fund");
    setMessage("");
    setCreateError("");
    setCreatedFund(null);
    txLog.clear();
    try {
      await renewSimulatedFeedsIfStale((label, hash) => txLog.add(label, hash));
      const response = await operatorFetch("/api/issuer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "A criação do fundo foi recusada.");
      txLog.add(`Criar fundo ${payload.symbol}`, result.hash);
      setCreatedFund({ index: result.index, token: result.token, symbol: payload.symbol });
      setMessage(`Fundo ${payload.symbol} criado e registrado na factory.`);
      invalidateFundCatalog();
      await catalog.reload();
      setFund(result.index);
      return true;
    } catch (error) {
      const text = error instanceof Error ? error.message : "Falha ao criar fundo.";
      setCreateError(text);
      return false;
    } finally {
      setBusy("");
    }
  }

  const result = (card: string) => messageCard === card ? <div aria-live="polite">{message && <Alert role="status"><AlertDescription>{message}</AlertDescription></Alert>}<TxLinks entries={txLog.entries} /></div> : null;
  return <Shell>
    <OperatorToken />
    <div className="flex min-w-0 flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 space-y-2">
        <span className="text-xs text-muted-foreground">Tomás Aurora · aberto a todos na demo · fundo {menuFunds.find((item) => item.index === fund)?.symbol ?? `Fundo ${fund + 1}`}</span>
        <h1 className="text-2xl font-semibold">Console do emissor</h1>
        <div role="group" aria-label="Fundo do console" className="flex flex-wrap gap-1">
          <span className="w-full text-sm text-muted-foreground">Fundo do console</span>
          {menuFunds.map((item) => <Button key={item.index} type="button" size="lg" variant={fund === item.index ? "secondary" : "ghost"} aria-pressed={fund === item.index} disabled={Boolean(busy)} onClick={() => { setMessage(""); setCreateError(""); setCreatedFund(null); txLog.clear(); setLoading(true); setFund(item.index); }}><IconeFundo fundo={item.index} /> {item.symbol}</Button>)}
        </div>
      </div>
    </div>
    <BlocoComoLer>Aprovar, revogar e congelar alteram as regras de identidade; excluir apaga o cadastro de um convidado. Este console envia as mudanças por rotas de servidor e mostra os estados lidos diretamente dos contratos.</BlocoComoLer>
    {loading && <p className="text-sm text-muted-foreground" role="status">Carregando estado dos contratos…</p>}
    {result("global")}
    <div className="grid min-w-0 gap-5">
      <Card className="min-w-0 gap-4 border-[var(--border-subtle)] p-5 shadow-none" aria-labelledby="investors">
        <h2 className="text-base font-semibold" id="investors">Investidores</h2>{result("investors")}
        <div className="hidden lg:block"><Table className="min-w-[700px]" containerProps={{ tabIndex: 0, role: "region", "aria-label": "Investidores, tabela com rolagem horizontal" }}>
          <TableCaption className="sr-only">Investidores</TableCaption>
          <TableHeader><TableRow><TableHead>Investidor</TableHead><TableHead>Jurisdi&#231;&#227;o</TableHead><TableHead className="text-right">Cotas</TableHead><TableHead>Estado</TableHead><TableHead>A&#231;&#245;es</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((row) => (
              <InvestorTableRow
                key={row.id}
                row={row}
                busy={Boolean(busy) || loading}
                onRemove={() => void removeRow(row)}
                onAction={(action) => void perform(`${ACTION_VERBS[action]} ${row.name}`, {
                  action,
                  ...(row.guest ? { address: row.address } : { persona: row.id }),
                  ...(action === "approve" ? { jurisdiction: row.guest ? row.jurisdiction || 1 : seedJurisdiction(row.id as "A" | "B" | "C" | "D" | "E") } : {}),
                }, "investors", row.name)}
              />
            ))}</TableBody>
          </Table></div>
        <div className="grid gap-3 lg:hidden">{rows.map((row) => <article key={row.id} className="min-w-0 rounded-md border p-3"><b>{row.name}</b><p>{jurisdictionName(row.jurisdiction)} · {row.balance.toLocaleString("pt-BR")} cotas</p><p>{row.frozen ? "Congelada" : !row.approved ? "Revogada" : row.releaseIn > 0n ? `Em carência · ${formatDuration(row.releaseIn)}` : "Aprovada"}</p><div className="mt-2 flex flex-wrap gap-2">{([row.approved ? "revoke" : "approve", row.frozen ? "unfreeze" : "freeze"] as const).map((action) => <Button key={action} variant="outline" disabled={Boolean(busy) || loading} onClick={() => void perform(`${ACTION_VERBS[action]} ${row.name}`, { action, ...(row.guest ? { address: row.address } : { persona: row.id }), ...(action === "approve" ? { jurisdiction: row.guest ? row.jurisdiction || 1 : seedJurisdiction(row.id as PersonaId) } : {}) }, "investors", row.name)}>{action === "revoke" ? "Revogar" : action === "approve" ? "Aprovar de novo" : action === "freeze" ? "Congelar" : "Descongelar"}</Button>)}{row.guest && <Button variant="ghost" disabled={Boolean(busy) || loading || row.frozen} onClick={() => void removeRow(row)}>Excluir</Button>}</div></article>)}</div>
      </Card>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-2">
        <Card className="min-w-0 gap-4 border-[var(--border-subtle)] p-5 shadow-none" aria-labelledby="attestation">
          <h2 className="text-base font-semibold" id="attestation">Atestação (teto de emissão declarado)</h2>{result("attestation")}
          <dl className="grid grid-cols-[1fr_auto] gap-2 text-sm [&_dt]:text-muted-foreground [&_dd]:text-right [&_dd]:font-mono [&_dd]:tabular-nums">
            <dt>Valor atestado</dt><dd className="num"><Valor tipo="consulta" usd6={attestation.max} tusd={formatUsd6(attestation.max)} /></dd>
            <dt>Emissor</dt><dd className="break-all">{attestation.issuerLabel || "—"}</dd><dt>Data da atestação</dt><dd>{formatTimestamp(attestation.attestedAt)}</dd><dt>Válida até</dt><dd className="num">{formatTimestamp(attestation.validUntil)}</dd>
            <dt>Emitido</dt><dd className="num">{attestation.supply.toLocaleString("pt-BR")} cotas</dd>
          </dl>
          <SeloEstado estado={attestation.valid ? "permitido" : "bloqueado"}>{attestation.valid ? "Válida" : "Expirada"}</SeloEstado>
          {funds.find((item) => item.index === fund)?.authorized ? <div className="space-y-2"><p className="text-sm text-muted-foreground"><Termo nome="Cotas emitidas / autorizadas">Cotas que existem sobre o teto definido pelo emissor.</Termo>: <span className="font-mono tabular-nums">{attestation.supply.toLocaleString("pt-BR")} / {funds.find((item) => item.index === fund)!.authorized.toLocaleString("pt-BR")}</span></p><Progress aria-label="Cotas emitidas sobre autorizadas" value={Math.min(100, Number(attestation.supply * 10000n / funds.find((item) => item.index === fund)!.authorized) / 100)} /></div> : null}
          <p className="text-sm text-muted-foreground">O Seed usa US$ 100.000,00 e validade de 365 dias. Atestação não é prova de reservas.</p>
          <Button variant="outline" size="lg" disabled={Boolean(busy) || loading} onClick={() => void renewAttestation()}>
            {busy === "Renovação da atestação" ? "Enviando…" : "Renovar atestação"}
          </Button>
        </Card>
        <Card className="min-w-0 gap-4 border-[var(--border-subtle)] p-5 shadow-none" aria-labelledby="parameters">
          <h2 className="text-base font-semibold" id="parameters">Parâmetros de regra</h2>{result("parameters")}
          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="max-bps">Limite de concentração (% das cotas autorizadas) · atual {readParameters.maxBps / 100}%</Label>
            <Input className="h-11 text-right font-mono tabular-nums" id="max-bps" type="number" min="1" max="100" value={parameters.maxBps / 100}
              onChange={(event) => setParameters({ ...parameters, maxBps: Math.round(Number(event.target.value) * 100) })} />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <Label htmlFor="lockup">Carência (segundos)</Label>
            <Input className="h-11 text-right font-mono tabular-nums" id="lockup" type="number" min="60" max="604800" value={parameters.lockup}
              onChange={(event) => setParameters({ ...parameters, lockup: Number(event.target.value) })} />
            <span className="muted sm">O valor real lido do contrato é {formatDuration(readParameters.lockup)}.</span>
          </div>
          <fieldset className="flex flex-col gap-1 border-0 p-0">
            <legend className="text-sm font-medium">Jurisdições permitidas</legend>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input className="size-5 accent-[var(--primary)]" type="checkbox" checked={parameters.br} onChange={(event) => setParameters({ ...parameters, br: event.target.checked })} /> Brasil (1)</label>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input className="size-5 accent-[var(--primary)]" type="checkbox" checked={parameters.pt} onChange={(event) => setParameters({ ...parameters, pt: event.target.checked })} /> Portugal (2)</label>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input className="size-5 accent-[var(--primary)]" type="checkbox" checked={parameters.us} onChange={(event) => setParameters({ ...parameters, us: event.target.checked })} /> Estados Unidos (9)</label>
          </fieldset>
          <Button size="lg" disabled={Boolean(busy) || loading || loadedFund !== fund} onClick={() => void saveParameters()}>
            {busy === "parameters" ? "Salvando…" : "Salvar parâmetros"}
          </Button>
        </Card>
      </div>
      <Card className="min-w-0 gap-5 border-[var(--border-subtle)] p-5 shadow-none" aria-labelledby="funds">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold" id="funds">Criar fundo</h2>
          <span className="muted sm">A factory registra o novo fundo e seus módulos na cadeia.</span>
        </div>
        <CriarFundo
          allowedFeeds={allowedFeeds}
          feedName={feedName}
          busy={busy === "create-fund"}
          onCreate={createFund}
        />
        {result("funds")}
        {createError && <Alert role="alert" variant="destructive">
          <div className="col-start-2 min-w-0 break-words"><b>Não foi possível criar o fundo.</b>
            <p>{createError}</p>
            {chain.id === 31337 && <Button variant="outline" size="lg" type="button" disabled={Boolean(busy) || loading} onClick={() => void renewFeeds()}>Renovar feeds simulados e fallback</Button>}
          </div>
        </Alert>}
        {createdFund && <Alert role="status" aria-live="polite">
          <div className="col-start-2 min-w-0 break-words"><b>Próximos passos para {createdFund.symbol}</b>
            <p>O novo token é {createdFund.token}. Os investidores já aprovados também valem para este fundo; falta declarar o teto de emissão (atestação).</p>
            <p><a href="#attestation">Declarar o teto de emissão</a></p>
          </div>
        </Alert>}
        <h3 className="text-base font-semibold">Fundos e feeds registrados</h3>
        {funds.map((item) => (
          <div key={item.index} className="min-w-0 space-y-4 rounded-md border border-[var(--border-subtle)] bg-background p-4">
            <h3 className="text-base font-semibold"><IconeFundo fundo={item.index} /> {item.symbol} · {item.name}</h3>
            <p className="p sm">
              <SeloEstado estado={item.routerSource === 1 ? "permitido" : "pendente"}>
                NAV usado: {item.routerSource === 1 ? "Chainlink" : item.routerSource === 2 ? "fallback assinado" : "indisponível"}
              </SeloEstado>{" "}
              NAV por cota pelo Chainlink: <b className="num">{item.chainlinkNav.fresh ? <Valor inline tipo="consulta" usd6={item.chainlinkNav.usd6} tusd={formatUsd6(item.chainlinkNav.usd6)} /> : "indisponível"}</b>
              {!item.chainlinkNav.fresh ? " — algum feed está desatualizado ou inválido: não há soma parcial, o roteador usa o fallback." : ""}
            </p>
            <NavEvidencia fund={item.index} />
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm [&_dt]:text-muted-foreground [&_dd]:text-right [&_dd]:font-mono [&_dd]:tabular-nums">
              <dt><Termo nome="Cotas emitidas / autorizadas">Cotas que existem sobre o teto definido pelo emissor.</Termo></dt><dd className="num">{item.supply.toLocaleString("pt-BR")} / {item.authorized.toLocaleString("pt-BR")}</dd>
              <dt><Termo nome="PL do fundo">Caixa contábil mais as posições a preço de mercado.</Termo></dt><dd className="num"><Valor tipo="consulta" usd6={item.plUsd6} tusd={formatUsd6(item.plUsd6)} /></dd>
              <dt><Termo nome="Caixa contábil">Parte do PL não aplicada em ativos; zero quando os pesos somam 100%.</Termo></dt><dd className="num"><Valor tipo="consulta" usd6={item.cashUsd6} tusd={formatUsd6(item.cashUsd6)} /></dd>
              <dt><Termo nome="Caixa físico (tUSD recebidos)">Todo o tUSD recebido pelo contrato; não é somado ao PL.</Termo></dt><dd className="num"><Valor tipo="consulta" usd6={item.physicalCashUsd6} tusd={formatUsd6(item.physicalCashUsd6)} /></dd>
            </dl>
            <p className="muted sm">Exposição simulada: o fundo não detém os ativos; sem resgate. O caixa físico é tudo que foi pago e nunca entra no PL.</p>
            <NavAssets cambio rows={navAssetRows(item.feeds, item.plUsd6, (feed) => item.feeds.find((row) => row.address.toLowerCase() === feed.toLowerCase())?.decimals ?? 8)} />
          </div>
        ))}
      </Card>
    </div>
  </Shell>;
}

function InvestorTableRow({ row, busy, onAction, onRemove }: { row: InvestorRow; busy: boolean; onAction: (action: "approve" | "revoke" | "freeze" | "unfreeze") => void; onRemove: () => void }) {
  let status = "Aprovada";
  if (row.frozen) status = "Congelada";
  else if (!row.approved) status = row.jurisdiction === 9 ? "Fora da lista" : "Revogada";
  else if (row.releaseIn > 0n) status = "Em carência";
  const badge = status === "Aprovada" ? "permitido" : status === "Congelada" || row.releaseIn > 0n && row.approved ? "pendente" : "bloqueado";
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-center gap-2">
          {row.avatar && <img className="av p" src={row.avatar} alt="" />}
          <b>{row.name}</b>
        </div>
      </TableCell>
      <TableCell>{jurisdictionName(row.jurisdiction)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{row.balance.toLocaleString("pt-BR")}</TableCell>
      <TableCell>
        <SeloEstado estado={badge}>
          {status}{status === "Em carência" ? ` · ${formatDuration(row.releaseIn)}` : ""}
        </SeloEstado>
      </TableCell>
      <TableCell>
        <div className="flex gap-2">
          {row.approved ? (
            <Button variant="outline" disabled={busy} onClick={() => onAction("revoke")}>Revogar</Button>
          ) : (
            <Button variant="outline" disabled={busy} onClick={() => onAction("approve")}>Aprovar de novo</Button>
          )}
          {row.frozen ? (
            <Button variant="outline" disabled={busy} onClick={() => onAction("unfreeze")}>Descongelar</Button>
          ) : (
            <Button variant="outline" disabled={busy} onClick={() => onAction("freeze")}>Congelar</Button>
          )}
          {row.guest && <Button variant="ghost" className="text-[var(--perigo)]" disabled={busy || row.frozen} title={row.frozen ? "Investidor congelado não pode ser excluído." : undefined} onClick={onRemove}>Excluir</Button>}
        </div>
      </TableCell>
    </TableRow>
  );
}

function seedJurisdiction(id: PersonaId) {
  if (id === "D") return 9;
  if (id === "E") return 2;
  return 1;
}

function jurisdictionName(code: number) {
  const names: Record<number, string> = { 1: "BR", 2: "PT", 9: "US" };
  return names[code] ?? `Código ${code}`;
}

function formatTimestamp(value: bigint) {
  return value === 0n ? "—" : new Date(Number(value) * 1000).toLocaleDateString("pt-BR");
}
