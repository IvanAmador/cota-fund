import { deployment } from "@/lib/generated/deployment";

export interface FundOption { index: number; symbol: string; name: string }
const liveFunds = new Map<number, FundOption>();

export function rememberFundOptions(funds: readonly FundOption[]): void {
  for (const fund of funds) liveFunds.set(fund.index, fund);
}

const seedFunds = [
  { symbol: "CBC", name: "Cripto Blue-chip" },
  { symbol: "ETHS", name: "ETH Staking" },
  { symbol: "BTCC", name: "Bitcoin Core" },
] as const;

export function buildFunds(count: number, names: readonly { symbol?: string; name?: string }[] = seedFunds): FundOption[] {
  if (!Number.isInteger(count) || count < 0) return [];
  return Array.from({ length: count }, (_, index) => ({
    index,
    symbol: names[index]?.symbol || `Fundo ${index + 1}`,
    name: names[index]?.name || `Fundo ${index + 1}`,
  }));
}

export const FUNDS = buildFunds(Number(deployment.fundCount));
export function fundByIndex(index: number): FundOption | undefined { return liveFunds.get(index) ?? FUNDS.find((fund) => fund.index === index); }
export function fundLabel(index: number): string { return fundByIndex(index)?.symbol ?? `Fundo ${index + 1}`; }
