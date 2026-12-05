"use client";

import { useEffect, useMemo, useState } from "react";
import { IconeFundo } from "@/components/IconeFundo";
import { parseAbiItem } from "viem";
import { SeloEstado, LinkExplorador } from "@/components/ui";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRead } from "@/lib/hooks/useRead";
import { cachedLogs } from "@/lib/contracts/market";
import { explorerTx } from "@/lib/chain";
import { PERSONAS, personaAddress } from "@/lib/personas";
import { explain, jurisdicao } from "@/lib/explain";
import { cotas } from "@/lib/format";
import { fundAddress, MARKET, publicClient, REGISTRY } from "@/lib/contracts/clients";
import { assembleTimeline, evidenceCounts, evidenceState, filterEvidence, withFund, dedupeEvidence, relativeAge, shortAddress, transferBlockedText, type EvidenceEntry } from "@/lib/evidence";
import { FUNDS, fundLabel } from "@/lib/funds";
import { NavEvidencia } from "@/components/NavEvidencia";
import { listGuests } from "@/lib/guests";
import { dataSaoPaulo } from "@/lib/cambio/convert";
import { buscarTaxas } from "@/lib/cambio/historico-client";
import { linhaHistorica } from "@/lib/cambio/evidencia";
import type { TaxaDia } from "@/lib/cambio/types";
import { useFundCatalog } from "@/lib/fund-catalog";

const Transfer = parseAbiItem("event Transfer(address indexed from,address indexed to,uint256 value)");
const Blocked = parseAbiItem("event TransferBlocked(address indexed from,address indexed to,uint256 qty,uint8 code,uint256 data)");
const Settled = parseAbiItem("event Settled(uint256 indexed id,address indexed fund,address buyer,address seller,uint256 qty,uint256 price,uint256 buyerPays,uint256 sellerReceives,uint256 treasuryAmount,uint8 source,uint64 navTs)");
const Refused = parseAbiItem("event SettlementRefused(uint256 indexed id,address indexed fund,uint8 code,uint256 data)");
const Revoked = parseAbiItem("event Revoked(address indexed who)");
const Approved = parseAbiItem("event Approved(address indexed who,uint8 jurisdiction)");

function nameFor(address: string): string {
  const persona = PERSONAS.find((item) => personaAddress(item.id).toLowerCase() === address.toLowerCase());
  return persona?.completo ?? listGuests().find((guest) => guest.address.toLowerCase() === address.toLowerCase())?.name ?? shortAddress(address);
}

async function loadTimeline(fundIndex: number): Promise<EvidenceEntry[]> {
  const client = publicClient();
  const fund = fundAddress(fundIndex);
  // Uma consulta por contrato (vários eventos por vez) e cache incremental compartilhado entre visitas:
  // antes eram 6 varreduras desde o deploy por fundo (~270 requisições em "Todos").
  const [fundLogs, marketLogs, registryLogs] = await Promise.all([
    cachedLogs(`${fund.toLowerCase()}:Transfer+TransferBlocked`, (fromBlock, toBlock) => client.getLogs({ address: fund, events: [Transfer, Blocked], fromBlock, toBlock })),
    cachedLogs(`${MARKET.toLowerCase()}:Settled+SettlementRefused`, (fromBlock, toBlock) => client.getLogs({ address: MARKET, events: [Settled, Refused], fromBlock, toBlock })),
    fundIndex === 0 ? cachedLogs(`${REGISTRY.toLowerCase()}:Revoked+Approved`, (fromBlock, toBlock) => client.getLogs({ address: REGISTRY, events: [Revoked, Approved], fromBlock, toBlock })) : Promise.resolve([]),
  ]);
  const sameFund = (value: string | undefined) => value?.toLowerCase() === fund.toLowerCase();
  const transfers = fundLogs.flatMap((log) => log.eventName === "Transfer" ? [log] : []);
  const blocked = fundLogs.flatMap((log) => log.eventName === "TransferBlocked" ? [log] : []);
  const settled = marketLogs.flatMap((log) => log.eventName === "Settled" && sameFund(log.args.fund) ? [log] : []);
  const refused = marketLogs.flatMap((log) => log.eventName === "SettlementRefused" && sameFund(log.args.fund) ? [log] : []);
  const revoked = registryLogs.flatMap((log) => log.eventName === "Revoked" ? [log] : []);
  const approved = registryLogs.flatMap((log) => log.eventName === "Approved" ? [log] : []);
  const raws: EvidenceEntry[] = [];
  const add = (entry: Omit<EvidenceEntry, "timestamp">) => raws.push(withFund({ ...entry, title: entry.kind === "Identidade atualizada" ? entry.title : `${entry.title} · ${fundLabel(fundIndex)}`, timestamp: 0 }, { fund, fundSymbol: fundLabel(fundIndex) }));
  for (const log of transfers) {
    const from = log.args.from!; const to = log.args.to!; const value = log.args.value!;
    const mint = from.toLowerCase() === "0x0000000000000000000000000000000000000000";
    add({ kind: "Transferida", title: mint ? "Emissão de cotas" : `${nameFor(from)} transferiu cotas`, description: mint ? `${cotas(value)} ${value === 1n ? "foi emitida" : "foram emitidas"} para ${nameFor(to)}.` : `${cotas(value)} ${value === 1n ? "passou" : "passaram"} de ${nameFor(from)} para ${nameFor(to)}.`, eventName: "Transfer", blockNumber: log.blockNumber!, logIndex: log.logIndex ?? 0, hash: log.transactionHash!, from, to });
  }
  for (const log of blocked) {
    const from = log.args.from!; const to = log.args.to!; const code = Number(log.args.code!); const data = log.args.data!;
    add({ kind: "Bloqueada", title: "Transferência bloqueada", description: transferBlockedText(code, data, from, to, nameFor), eventName: "TransferBlocked", code, blockNumber: log.blockNumber!, logIndex: log.logIndex ?? 0, hash: log.transactionHash!, from, to });
  }
  for (const log of settled) {
    const args = log.args;
    add({ kind: "Liquidada", title: `Oferta #${args.id} liquidada`, description: `${nameFor(args.seller!)} vendeu ${cotas(args.qty!)} para ${nameFor(args.buyer!)}. Comprador pagou ${formatUsd(args.buyerPays!)}; vendedor recebeu ${formatUsd(args.sellerReceives!)} e tesouraria ${formatUsd(args.treasuryAmount!)}.`, eventName: "Settled", blockNumber: log.blockNumber!, logIndex: log.logIndex ?? 0, hash: log.transactionHash!, from: args.seller!, to: args.buyer!, fund, buyerPays: args.buyerPays!, sellerReceives: args.sellerReceives!, treasuryAmount: args.treasuryAmount!, source: Number(args.source!), navTs: args.navTs! });
  }
  for (const log of refused) {
    const code = Number(log.args.code!); const reason = explain(code, log.args.data!);
    add({ kind: "Recusada", title: "Liquidação recusada", description: `${reason.mensagem} ${reason.acao}`, eventName: "SettlementRefused", code, blockNumber: log.blockNumber!, logIndex: log.logIndex ?? 0, hash: log.transactionHash!, fund });
  }
  for (const log of revoked) {
    const who = log.args.who!;
    add({ kind: "Identidade atualizada", title: `Aprovação revogada para ${nameFor(who)}`, description: "O registro de identidade gravou a revogação.", eventName: "Revoked", blockNumber: log.blockNumber!, logIndex: log.logIndex ?? 0, hash: log.transactionHash!, from: who });
  }
  for (const log of approved) {
    const who = log.args.who!;
    add({ kind: "Identidade atualizada", title: `Aprovação registrada para ${nameFor(who)}`, description: `Jurisdição ${jurisdicao(log.args.jurisdiction!)} registrada no emissor.`, eventName: "Approved", blockNumber: log.blockNumber!, logIndex: log.logIndex ?? 0, hash: log.transactionHash!, to: who });
  }
  const latest = assembleTimeline(raws);
  const timestamps = await Promise.all([...new Set(latest.map((entry) => entry.blockNumber.toString()))].map(async (block) => {
    const header = await client.getBlock({ blockNumber: BigInt(block) });
    return [block, Number(header.timestamp)] as const;
  }));
  const byBlock = new Map(timestamps);
  return latest.map((entry) => ({ ...entry, timestamp: byBlock.get(entry.blockNumber.toString()) ?? 0 }));
}

function formatUsd(value: bigint): string {
  return `US$ ${(Number(value) / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function EvidenceTimeline() {
  const [filter, setFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState<"todos" | "bloqueios" | "operacoes" | "identidade">("todos");
  const [visible, setVisible] = useState(15);
  const catalog = useFundCatalog();
  const funds = catalog.data ?? FUNDS;
  const query = useRead(async () => assembleTimeline(dedupeEvidence((await Promise.all(funds.map((fund) => loadTimeline(fund.index)))).flat())), [catalog.data]);
  const [taxas, setTaxas] = useState<Record<string, TaxaDia>>({});
  useEffect(() => {
    const controller = new AbortController();
    setTaxas({});
    const datas = [...new Set((query.data ?? []).filter(entry => entry.kind === "Liquidada" && entry.timestamp > 0).map(entry => dataSaoPaulo(entry.timestamp)))];
    const hoje = dataSaoPaulo(Date.now() / 1000);
    void buscarTaxas(datas.filter(data => data >= "2026-11-01" && data <= hoje), controller.signal).then(result => { if (!controller.signal.aborted) setTaxas(result); }).catch(() => {});
    return () => controller.abort();
  }, [query.data]);
  const fundEntries = (query.data ?? []).filter((entry) => filter === "all" || !entry.fundSymbol || entry.fundSymbol === filter);
  const entries = filterEvidence(fundEntries, kindFilter);
  const counts = useMemo(() => evidenceCounts(fundEntries), [query.data, filter]);
  return <Card role="region" className="min-w-0 gap-4 rounded-md border-[var(--border-subtle)] p-4 shadow-none" aria-labelledby="timeline-title">
    <label className="flex flex-col gap-2 text-sm font-medium sm:max-w-48">Fundo<IconeFundo fundo={funds.find((fund) => fund.symbol === filter)?.index ?? -1} /><select className="h-11 w-full rounded-md border border-input bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]" aria-label="Filtrar por fundo" value={filter} onChange={(event) => { setFilter(event.target.value); setVisible(15); }}><option value="all">Todos</option>{funds.map((fund) => <option key={fund.index} value={fund.symbol}>{fund.symbol}</option>)}</select></label>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold" id="timeline-title">Linha do tempo</h2><div className="flex flex-wrap gap-2">{([ ["todos", "Todos"], ["bloqueios", query.data ? `${counts.blocked} bloqueios` : "Bloqueios"], ["operacoes", query.data ? `${counts.operations} operações` : "Operações"], ["identidade", "Identidade"] ] as const).map(([value, label]) => <Button key={value} type="button" variant={kindFilter === value ? "secondary" : "outline"} aria-pressed={kindFilter === value} onClick={() => { setKindFilter(value); setVisible(15); }}>{label}</Button>)}</div></div>
    {query.loading && !query.data && <div className="space-y-3" aria-label="Carregando evidências" aria-busy="true"><Skeleton className="h-20"/><Skeleton className="h-20"/><Skeleton className="h-20"/></div>}
    {Boolean(query.error) && !query.data && <div role="alert" className="min-w-0 space-y-2 rounded-md border border-border p-4"><div><b>Não foi possível ler os eventos da rede.</b><p className="break-words">{String(query.error)}</p><Button size="lg" variant="outline" type="button" onClick={() => void query.reload()}>Tentar de novo</Button></div></div>}
    {query.data && entries.length === 0 && <p className="text-sm text-muted-foreground" aria-live="polite">Nenhum evento ainda.</p>}
    {entries.length > 0 && <ol className="m-0 list-none divide-y divide-[var(--border-subtle)] p-0" aria-live="polite">{entries.slice(0, visible).map((entry) => <li className="flex min-w-0 flex-wrap items-start gap-3 py-4 first:pt-0" key={`${entry.hash}-${entry.logIndex}`}>
      <SeloEstado estado={evidenceState(entry)}>{entry.kind}</SeloEstado><div className="min-w-0 flex-1 basis-48 break-words text-sm"><p><b>{entry.title}.</b> {entry.description}</p>{entry.kind === "Liquidada" && linhaHistorica(entry, taxas) && <p>{linhaHistorica(entry, taxas)}</p>}<span className="text-xs text-muted-foreground">Evento {entry.eventName}{entry.code === undefined ? "" : ` · ${explain(entry.code).name} (${entry.code})`} · {relativeAge(entry.timestamp)}</span></div>
      {entry.kind === "Liquidada" && entry.source !== undefined && entry.navTs !== undefined && <NavEvidencia fund={funds.find((item) => item.symbol === entry.fundSymbol)?.index ?? 0} triggerLabel={`NAV ${entry.source === 1 ? "Chainlink" : entry.source === 2 ? "fallback assinado" : `fonte ${entry.source}`}`} settlement={{ source: entry.source, navTs: entry.navTs, hash: entry.hash as `0x${string}` }} />}
      <span className="min-w-0 break-all font-mono text-xs"><LinkExplorador href={entry.hash ? explorerTx(entry.hash) : null}>{shortAddress(entry.hash)}</LinkExplorador></span>
    </li>)}</ol>}
    {visible < entries.length && <Button type="button" variant="outline" onClick={() => setVisible((n) => n + 15)}>Ver mais</Button>}
  </Card>;
}
