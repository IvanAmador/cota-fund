import { cambioView } from "./cambio-view";
import { formatUsd } from "@/lib/market-view";

export function portfolioView(data: unknown) {
  if (!data || typeof data !== "object") return null;
  const value = data as Record<string, unknown>;
  const digits = (v: unknown): v is string => typeof v === "string" && /^\d+$/.test(v);
  if (!digits(value.usdBalance) || !Array.isArray(value.funds) || typeof value.asOf !== "number" || !Number.isFinite(value.asOf)) return null;
  const cambio = cambioView(data);
  type Row = { symbol: string; name: string; balance: string; released: string; locked: string; release: string | null; value: string; valueBrl?: string | null; hasLocked: boolean };
  const funds: Row[] = [];
  const emptyFunds: Row[] = [];
  let total = 0n;
  let complete = true;
  for (const entry of value.funds) {
    if (!entry || typeof entry !== "object") return null;
    const fund = entry as Record<string, unknown>;
    if (typeof fund.symbol !== "string" || typeof fund.name !== "string" || !digits(fund.balance) || !digits(fund.released) || !digits(fund.locked) || !digits(fund.nextRelease)) return null;
    const seconds = Number(fund.nextRelease);
    const date = new Date(value.asOf + seconds * 1000);
    const estimated = digits(fund.valorEstimadoUsd6) ? BigInt(fund.valorEstimadoUsd6) : null;
    if (estimated === null) complete = false;
    else total += estimated;
    const item = { symbol: fund.symbol, name: fund.name, balance: BigInt(fund.balance).toLocaleString("pt-BR"), released: BigInt(fund.released).toLocaleString("pt-BR"), locked: BigInt(fund.locked).toLocaleString("pt-BR"), hasLocked: BigInt(fund.locked) > 0n, release: seconds > 0 && Number.isFinite(date.getTime()) ? `libera em ${date.toLocaleDateString("pt-BR")}` : null, value: estimated !== null ? `${formatUsd(estimated)}` : "Não disponível" };
    if (cambio) Object.assign(item, { valueBrl: cambio.valor(fund.valorEstimadoUsd6) });
    (BigInt(fund.balance) === 0n ? emptyFunds : funds).push(item);
  }
  return { ...(cambio ? { cambio: cambio.label, balanceBrl: cambio.valor(value.usdBalance), fundsTotalBrl: complete ? cambio.valor(String(total)) : null, totalWealthBrl: complete ? cambio.valor(String(total + BigInt(value.usdBalance))) : null } : {}), balance: `${formatUsd(BigInt(value.usdBalance))}`, funds, emptyFunds, fundsTotal: complete ? `${formatUsd(total)}` : null, totalWealth: complete ? `${formatUsd(total + BigInt(value.usdBalance))}` : null };
}
