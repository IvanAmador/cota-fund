import { formatScaled } from "./format-price";
import type { IconKey } from "./icons";

export interface NavEvidenceInput {
  feed: string;
  unitsPerShare: bigint;
  price: bigint;
  updatedAt: bigint;
  valueUsd6: bigint;
  maxAge?: bigint;
  roundId?: bigint;
}

export interface NavEvidenceRow extends NavEvidenceInput {
  ageSeconds: number;
  fresh: boolean;
}

export interface ChainlinkRound {
  roundId: bigint;
  answer: bigint;
  updatedAt: bigint;
  decimals: number;
}

export interface ChainlinkRoundEvidence extends ChainlinkRound {
  ageSeconds: number;
  price: string;
}

export function buildChainlinkRoundEvidence(round: ChainlinkRound, nowSeconds: number): ChainlinkRoundEvidence {
  const ageSeconds = Math.max(0, nowSeconds - Number(round.updatedAt));
  const price = Number(round.answer) / (10 ** round.decimals);
  return { ...round, ageSeconds, price: Number.isFinite(price) ? price.toLocaleString("pt-BR", { maximumFractionDigits: 8 }) : "indisponível" };
}

export interface SignedReportEvidence {
  valueUsd6: bigint;
  validUntil: bigint;
  nonce: bigint;
  signer?: string;
}

export function isSignedReportValid(report: SignedReportEvidence, nowSeconds: number): boolean {
  return report.valueUsd6 > 0n && Number(report.validUntil) >= nowSeconds;
}

export function buildNavEvidenceRows(components: readonly NavEvidenceInput[], nowSeconds: number): NavEvidenceRow[] {
  return components.map((component) => {
    const ageSeconds = Math.max(0, nowSeconds - Number(component.updatedAt));
    return { ...component, ageSeconds, fresh: component.maxAge === undefined || BigInt(ageSeconds) <= component.maxAge };
  });
}

export function formatAge(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "idade desconhecida";
  if (seconds < 60) return `${Math.floor(seconds)} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

export function navSourceLabel(source: number): string {
  if (source === 1) return "Chainlink";
  if (source === 2) return "Fallback assinado";
  return "Indisponível";
}

const FEEDS: Record<string, { name: string; symbol: string; decimals: number; icon: IconKey }> = {
  "0x4adc67696ba383f43dd60a9e78f2c97fbbfc7cb1": { name: "ETH/USD", symbol: "ETH", decimals: 18, icon: "eth" },
  "0x0fb99723aee6f420bead13e6bbb79b7e6f034298": { name: "BTC/USD", symbol: "BTC", decimals: 8, icon: "btc" },
  "0xb113f5a928bcff189c998ab20d753a47f9de5a61": { name: "LINK/USD", symbol: "LINK", decimals: 18, icon: "link" },
  "0xcdb419e41134a9d88d5673067b33b64d7e21fb6c": { name: "wstETH/USD", symbol: "wstETH", decimals: 18, icon: "wsteth" },
  "0x3c65e28d357a37589e1c7c86044a9f44ddc17134": { name: "cbETH/USD", symbol: "cbETH", decimals: 18, icon: "cbeth" },
};
export function feedDetails(address: string, index: number): { name: string; symbol: string; decimals: number; icon: IconKey } {
  return FEEDS[address.toLowerCase()] ?? { name: `Ativo ${index + 1}`, symbol: "", decimals: 18, icon: "placeholder" };
}

export interface NavAssetRow {
  feed: string; name: string; symbol: string; icon: IconKey; quantity: string; unitPrice: string;
  targetPct: string; currentPct: string; valueUsd6: bigint; updatedAt: bigint;
}

export function navAssetRows(assets: readonly { feed: string; weightBps: number; qty: bigint; price: bigint; updatedAt: bigint; valueUsd6: bigint }[], plUsd6: bigint, feedDecimals: (feed: string) => number): NavAssetRow[] {
  return assets.map((asset, index) => {
    const details = feedDetails(asset.feed, index);
    return {
      feed: asset.feed, name: details.name, symbol: details.symbol, icon: details.icon,
      quantity: `${formatScaled(asset.qty, details.decimals, 4, 4)}${details.symbol ? ` ${details.symbol}` : ""}`,
      unitPrice: `US$ ${formatScaled(asset.price, feedDecimals(asset.feed), 2, 6)}`,
      targetPct: `${formatScaled(BigInt(asset.weightBps), 2, 0, 2)}%`,
      currentPct: `${formatScaled(plUsd6 > 0n ? asset.valueUsd6 * 10_000n / plUsd6 : 0n, 2, 0, 2)}%`,
      valueUsd6: asset.valueUsd6, updatedAt: asset.updatedAt,
    };
  });
}
