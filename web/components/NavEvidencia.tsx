"use client";
import { Valor, OrigemConsulta } from "@/components/Valor";
import { IconeFundo } from "@/components/IconeFundo";
import { Icone } from "@/components/Icone";
import { lembrarCesta } from "@/lib/cestas";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { walletData } from "@/lib/contracts";
import { contractAddress, fundNavAddress, fundAddress } from "@/lib/contracts/clients";
import { readChainlinkRound, readFundFeedMaxAge, readSignedNavReport } from "@/lib/contracts/nav-reads";
import { explorerAddress, explorerTx } from "@/lib/chain";
import { useRead } from "@/lib/hooks/useRead";
import { buildChainlinkRoundEvidence, navSourceLabel, formatAge, feedDetails, navAssetRows } from "@/lib/nav-evidence";
import { NavAssets } from "@/components/NavAssets";
import { fundLabel } from "@/lib/funds";
import { personaAddress, type PersonaId } from "@/lib/personas";

interface SettlementEvidence {
  source: number;
  navTs: bigint;
  hash: `0x${string}`;
}

function AddressLine({ label, address }: { label: string; address: string }) {
  const href = explorerAddress(address);
  return <p><b>{label}:</b> {href ? <a href={href} target="_blank" rel="noreferrer">{address}</a> : address}</p>;
}

function usd(value: bigint): string {
  return (Number(value) / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function NavEvidencia({ fund, persona = "A", settlement, triggerLabel }: {
  fund: number;
  persona?: PersonaId;
  settlement?: SettlementEvidence;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(false);
  const query = useRead(async () => {
    if (!active) return undefined;
    const snapshot = await walletData(fund, personaAddress(persona));
    lembrarCesta(fund, snapshot.assets.map((asset) => asset.feed));
    const rounds = await Promise.all(snapshot.assets.map(async (component) => {
      const [round, config] = await Promise.all([
        readChainlinkRound(component.feed),
        readFundFeedMaxAge(fund, component.feed),
      ]);
      return { component, round, maxAge: config };
    }));
    const fallback = snapshot.nav.source === 2
      ? await readSignedNavReport(contractAddress(`fund${fund}_fallbackOracle`))
      : undefined;
    return { snapshot, rounds, fallback };
  }, [fund, persona, active]);

  const evidence = query.data;
  const snapshot = evidence?.snapshot;
  const navText = snapshot
    ? <>{navSourceLabel(snapshot.nav.source)} · {snapshot.nav.fresh ? <Valor inline tipo="consulta" usd6={snapshot.nav.usd6} tusd={`US$ ${usd(snapshot.nav.usd6)}`} /> : "NAV indisponível"}</>
    : "NAV · evidências";

  return <Dialog open={open} onOpenChange={(nextOpen) => { if (nextOpen) { if (active) void query.reload(); else setActive(true); } setOpen(nextOpen); }}>
    <DialogTrigger asChild><Button type="button" variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal text-left">{triggerLabel ?? navText}</Button></DialogTrigger>
    <DialogContent showCloseButton={false} className="max-h-[88vh] max-w-[calc(100%-2rem)] overflow-y-auto rounded-md border-[var(--border-subtle)] bg-card text-foreground shadow-none sm:max-w-[920px] [&_a]:break-all [&_a]:text-primary [&_a]:underline [&_p]:break-words">
      <DialogHeader className="flex-row flex-wrap items-start justify-between gap-3 text-left">
        <div><DialogTitle>Evidências do NAV · <IconeFundo fundo={fund} /> {fundLabel(fund)}</DialogTitle>
        <DialogDescription className="sr-only">Leituras e memória de cálculo do NAV do fundo.</DialogDescription></div>
        <DialogClose asChild><Button type="button" variant="outline">Fechar</Button></DialogClose>
      </DialogHeader>
        {settlement && <section className="intro" aria-label="NAV da liquidação">
          <div>
            <b>NAV usado na liquidação</b>
            <p>Fonte: {navSourceLabel(settlement.source)} · horário do NAV: {new Date(Number(settlement.navTs) * 1000).toLocaleString("pt-BR")}.</p>
            {explorerTx(settlement.hash) && <a href={explorerTx(settlement.hash)!} target="_blank" rel="noreferrer">Hash da transação: {settlement.hash}</a>}
            {!explorerTx(settlement.hash) && <p>Hash da transação: <span className="hash">{settlement.hash}</span></p>}
          </div>
        </section>}
        {query.loading && !evidence ? <p>Consultando leituras on-chain…</p> : null}
        {Boolean(query.error) && <p role="alert">Não foi possível carregar as evidências: {String(query.error)}</p>}
        {snapshot && <>
          <OrigemConsulta /><h3 className="t3">Leitura atual · agora</h3>
          <p>Fonte: <b>{navSourceLabel(snapshot.nav.source)}</b>. NAV por cota: <b><Valor inline tipo="consulta" usd6={snapshot.nav.usd6} tusd={`US$ ${usd(snapshot.nav.usd6)}`} /></b>.</p>
          <p>Atualizado em {new Date(snapshot.nav.timestamp * 1000).toLocaleString("pt-BR")} · idade {formatAge(Math.max(0, Math.floor(Date.now() / 1000) - snapshot.nav.timestamp))} · {snapshot.nav.fresh ? "fresco" : "desatualizado"}.</p>
          <AddressLine label="Token do fundo" address={fundAddress(fund)} />
          <AddressLine label="FundNav (contabilidade do fundo)" address={fundNavAddress(fund)} />
          <AddressLine label="NavRouter" address={contractAddress(`fund${fund}_router`)} />
          <AddressLine label="NavOracle fallback" address={contractAddress(`fund${fund}_fallbackOracle`)} />
          <h3 className="t3">Rodadas Chainlink atuais · agora</h3>
          <p className="muted sm">O maxAge vem de feedInfo da factory; o FundNav copia essa janela ao criar cada fundo.</p>
          <div className="grid min-w-0 gap-3">
            {evidence.rounds.map(({ component, round, maxAge }, index) => {
              const row = buildChainlinkRoundEvidence(round, Math.floor(Date.now() / 1000));
              const name = feedDetails(component.feed, index).name;
              const href = explorerAddress(component.feed);
              const short = `${component.feed.slice(0, 6)}…${component.feed.slice(-4)}`;
              return <article key={`${component.feed}-${index}`} className="min-w-0 rounded-md border p-3 text-sm">
                <p><Icone chave={feedDetails(component.feed, index).icon} /> <b>{name}</b> · {href ? <a href={href} target="_blank" rel="noreferrer" title={component.feed} aria-label={`Endereço do feed ${name} no explorador`}>{short}</a> : <span title={component.feed}>{short}</span>}</p>
                <p>Preço: US$ {row.price} · idade: {formatAge(row.ageSeconds)} / {maxAge.toString()} s</p>
                <p>Round ID: <span className="break-all">{row.roundId.toString()}</span> · atualizado em {new Date(Number(row.updatedAt) * 1000).toLocaleString("pt-BR")}</p>
              </article>;
            })}
          </div>
          <h3 className="t3">Memória de cálculo do NAV · agora</h3>
          <p className="muted sm">NAV por cota = (caixa contábil + posições marcadas a mercado) ÷ cotas emitidas. Exposição simulada: o fundo não detém os ativos.</p>
          <NavAssets cambio rows={navAssetRows(snapshot.assets, snapshot.plUsd6, (feed) => evidence.rounds.find(({ component }) => component.feed.toLowerCase() === feed.toLowerCase())?.round.decimals ?? 8)} />
          <p><b>Caixa contábil:</b> <Valor inline tipo="consulta" usd6={snapshot.cashUsd6} tusd={`US$ ${usd(snapshot.cashUsd6)}`} /> · <b>posições:</b> <Valor inline tipo="consulta" usd6={snapshot.plUsd6 > snapshot.cashUsd6 ? snapshot.plUsd6 - snapshot.cashUsd6 : 0n} tusd={`US$ ${usd(snapshot.plUsd6 > snapshot.cashUsd6 ? snapshot.plUsd6 - snapshot.cashUsd6 : 0n)}`} /> · <b>PL:</b> <Valor inline tipo="consulta" usd6={snapshot.plUsd6} tusd={`US$ ${usd(snapshot.plUsd6)}`} />.</p>
          <p><b>Cotas emitidas:</b> {snapshot.totalSupply.toString()} de {snapshot.authorizedShares.toString()} autorizadas · <b>tUSD recebidos pelo fundo (caixa físico):</b> <Valor inline tipo="consulta" usd6={snapshot.physicalCashUsd6} tusd={`US$ ${usd(snapshot.physicalCashUsd6)}`} />. O caixa físico é tudo que foi pago e não é somado ao PL.</p>
          {evidence.fallback && <section>
            <h3 className="t3">Último relatório assinado do fallback · agora</h3>
            <p>Valor: <b><Valor inline tipo="consulta" usd6={evidence.fallback.valueUsd6} tusd={`US$ ${usd(evidence.fallback.valueUsd6)}`} /></b> · válido até {new Date(Number(evidence.fallback.validUntil) * 1000).toLocaleString("pt-BR")} · nonce {evidence.fallback.nonce.toString()}.</p>
            <AddressLine label="Assinante configurado" address={evidence.fallback.signer} />
          </section>}
        </>}
    </DialogContent>
  </Dialog>;
}
