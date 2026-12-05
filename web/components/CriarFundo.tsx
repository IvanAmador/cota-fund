"use client";
import { ApoioReais, Valor } from "@/components/Valor";
import { Icone } from "@/components/Icone";
import { feedDetails } from "@/lib/nav-evidence";

import { useState } from "react";
import {
  allocationPreview,
  usdToUsd6,
  canCreateFund,
  toCreateFundPayload,
  validateCreateFund,
  type CreateFundForm,
} from "@/lib/create-fund";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatUsd6 } from "@/lib/subscribe-view";

export interface AllowedFeed {
  address: `0x${string}`;
  decimals: number;
  maxAge: bigint;
}

interface AssetRow {
  feed: string;
  weightPercent: string;
  assetDecimals: number;
}

export type CreateFundPayload = ReturnType<typeof toCreateFundPayload>;

interface Props {
  allowedFeeds: AllowedFeed[];
  feedName: (address: string) => string;
  busy: boolean;
  /** Retorna true quando o fundo foi criado (o formulário então é limpo). */
  onCreate: (payload: CreateFundPayload) => Promise<boolean>;
}

const EMPTY_ROW: AssetRow = { feed: "", weightPercent: "", assetDecimals: 18 };

/** Decimais on-chain do ativo real; evita que um valor errado (ex.: 0 para BTC) deixe o fundo todo em caixa. */
const KNOWN_ASSET_DECIMALS: Record<string, number> = { BTC: 8, ETH: 18, LINK: 18, WSTETH: 18, CBETH: 18 };

function knownDecimals(name: string): number | undefined {
  return KNOWN_ASSET_DECIMALS[name.split("/")[0].trim().toUpperCase()];
}

function percentText(bps: number | null): string {
  return bps === null ? "—" : `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

export function CriarFundo({ allowedFeeds, feedName, busy, onCreate }: Props) {
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [shares, setShares] = useState("1000");
  const [initialNav, setInitialNav] = useState("10");
  const [limitPercent, setLimitPercent] = useState("10");
  const [rows, setRows] = useState<AssetRow[]>([{ ...EMPTY_ROW }]);
  /** Os avisos só aparecem depois de uma tentativa de criar o fundo. */
  const [attempted, setAttempted] = useState(false);

  const limit = Number(limitPercent.replace(",", "."));
  const limitValid = Number.isFinite(limit) && limit >= 1 && limit <= 100;
  const form: CreateFundForm = {
    symbol,
    name,
    authorizedShares: shares,
    initialNavUsd: initialNav,
    maxBps: limitValid ? Math.round(limit * 100) : 0,
    assets: rows.map((row) => ({ feed: row.feed, weightPercent: row.weightPercent, assetDecimals: row.assetDecimals })),
  };
  const preview = allocationPreview(form);
  const initialNavUsd6 = usdToUsd6(initialNav);
  const reasons = validateCreateFund(form);
  const ready = canCreateFund(form);
  const limitShares = preview.initialPlUsd6 !== null && /^\d+$/.test(shares) ? (BigInt(shares) * BigInt(Math.round(limit * 100))) / 10_000n : null;

  function updateRow(index: number, patch: Partial<AssetRow>) {
    setRows(rows.map((row, position) => position === index ? { ...row, ...patch } : row));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!ready) return;
    const created = await onCreate(toCreateFundPayload(form));
    if (created) {
      setAttempted(false);
      setSymbol("");
      setName("");
      setRows([{ ...EMPTY_ROW }]);
    }
  }

  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="fund-symbol">Símbolo</Label>
          <Input className="h-11" id="fund-symbol" value={symbol} maxLength={8} placeholder="EX.: CBC" onChange={(event) => setSymbol(event.target.value.toUpperCase())} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="fund-name">Nome do fundo</Label>
          <Input className="h-11" id="fund-name" value={name} maxLength={40} placeholder="Ex.: Cesta Cripto Balanceada" onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="fund-shares">Cotas autorizadas</Label>
          <Input className="h-11" id="fund-shares" inputMode="numeric" value={shares} aria-invalid={shares !== "" && !/^\d{1,13}$/.test(shares)} onChange={(event) => setShares(event.target.value)} />
          <small className="text-sm text-muted-foreground">Teto de emissão: as cotas só nascem quando alguém subscreve, até esse número.</small>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="fund-nav">Valor inicial da cota (US$)</Label>
          <Input className="h-11" id="fund-nav" inputMode="decimal" value={initialNav} onChange={(event) => setInitialNav(event.target.value)} />
          {initialNavUsd6 !== null && <ApoioReais usd6={initialNavUsd6} />}
          <small className="text-sm text-muted-foreground">Preço da primeira subscrição. Depois disso o NAV vem do patrimônio do fundo.</small>
        </div>
        <div className="flex min-w-0 flex-col gap-2 md:col-span-2">
          <Label htmlFor="fund-limit">Limite de concentração (% das cotas autorizadas)</Label>
          <Input className="h-11" id="fund-limit" inputMode="decimal" value={limitPercent} aria-invalid={!limitValid} onChange={(event) => setLimitPercent(event.target.value)} />
          <small className="text-sm text-muted-foreground">
            Um investidor pode ter até {limitShares === null ? "X" : limitShares.toLocaleString("pt-BR")} cotas sem depender de outros investidores.
            O limite é calculado sobre as cotas autorizadas, não sobre as já emitidas.
          </small>
        </div>
        <p className="min-w-0 break-words text-sm text-muted-foreground md:col-span-2">Signer do fallback: {process.env.NEXT_PUBLIC_ORACLE_SIGNER ? `${process.env.NEXT_PUBLIC_ORACLE_SIGNER} (definido no servidor)` : "definido no servidor"}</p>
      </div>

      <h3 className="text-base font-semibold">Composição do fundo</h3>
      <p className="text-sm text-muted-foreground">Informe o <b>percentual-alvo</b> de cada ativo. O que não estiver em ativos fica em caixa (tUSD). Cada subscrição aplica o dinheiro nesses percentuais; o NAV não muda por causa de uma subscrição.</p>
      <ul className="space-y-3">
        {rows.map((row, index) => (
          <li key={index} className="grid min-w-0 items-end gap-3 rounded-md border border-[var(--border-subtle)] p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor={`feed-${index}`}>Ativo</Label>
              <div className="flex min-w-0 items-center gap-2">
                <Icone chave={row.feed ? feedDetails(row.feed, index).icon : "placeholder"} />
                <select className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id={`feed-${index}`} value={row.feed} onChange={(event) => {
                  const known = event.target.value ? knownDecimals(feedName(event.target.value)) : undefined;
                  updateRow(index, { feed: event.target.value, assetDecimals: known ?? 18 });
                }}>
                  <option value="">Escolha um ativo</option>
                  {allowedFeeds.map((candidate) => <option key={candidate.address} value={candidate.address}>{feedName(candidate.address)}</option>)}
                </select>
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor={`weight-${index}`}>Percentual (%)</Label>
              <Input className="h-11" id={`weight-${index}`} inputMode="decimal" value={row.weightPercent} placeholder="25"
                aria-invalid={row.weightPercent !== "" && !/^\d+([.,]\d{1,2})?$/.test(row.weightPercent)}
                onChange={(event) => updateRow(index, { weightPercent: event.target.value })} />
            </div>
            <div className="flex flex-col gap-2 text-sm">
              <span className="text-sm leading-none text-muted-foreground">Exposição no lançamento</span>
              <b className="num flex min-h-11 items-center">{preview.exposureUsd6[index] === null ? "—" : <Valor tipo="consulta" usd6={preview.exposureUsd6[index]!} tusd={formatUsd6(preview.exposureUsd6[index]!)} />}</b>
            </div>
            <Button variant="outline" size="lg" type="button" disabled={rows.length <= 1} onClick={() => setRows(rows.filter((_, position) => position !== index))}>Remover</Button>
          </li>
        ))}
      </ul>
      <div className="acoes">
        <Button variant="outline" size="lg" type="button" disabled={rows.length >= 5} onClick={() => setRows([...rows, { ...EMPTY_ROW }])}>Adicionar ativo</Button>
      </div>

      <dl className="grid gap-4 rounded-md border border-[var(--border-subtle)] p-4 text-sm sm:grid-cols-3 lg:grid-cols-6 [&_dt]:text-muted-foreground [&_dd]:font-mono [&_dd]:tabular-nums">
        <div><dt>PL de lançamento</dt><dd className="num">{preview.initialPlUsd6 === null ? "—" : <Valor tipo="consulta" usd6={preview.initialPlUsd6} tusd={formatUsd6(preview.initialPlUsd6)} />}</dd></div>
        <div><dt>Em ativos</dt><dd>{percentText(preview.totalWeightBps)}</dd></div>
        <div><dt>Caixa-alvo</dt><dd>{percentText(preview.cashWeightBps)}</dd></div>
        <div><dt>Carência</dt><dd>180 s</dd></div>
        <div><dt>Jurisdições</dt><dd>BR e PT</dd></div>
        <div><dt>Validade do fallback</dt><dd>24 h</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">Exposição simulada: o fundo não detém os ativos; sem resgate. O PL de lançamento só existe depois que todas as cotas forem subscritas.</p>

      {attempted && reasons.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-perda" role="alert">
          {reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      )}
      <div className="acoes">
        <Button size="lg" type="submit" disabled={busy}>{busy ? "Criando fundo…" : "Criar fundo"}</Button>
      </div>
    </form>
  );
}
