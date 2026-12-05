import { formatScaled } from "@/lib/format-price";
export function parseTaxaE6(bid: string): bigint | null {
  if (!/^\d+(?:\.\d+)?$/.test(bid)) return null;
  const [whole, fraction = ""] = bid.split(".");
  const value = BigInt(whole) * 1_000_000n + BigInt((fraction + "000000").slice(0, 6));
  if (value < 500_000n || value > 100_000_000n || (value === 100_000_000n && /[1-9]/.test(fraction.slice(6)))) return null;
  return value;
}
function arredondar(value: bigint, divisor: bigint): bigint {
  return value < 0n ? -((-value + divisor / 2n) / divisor) : (value + divisor / 2n) / divisor;
}
export function usd6ParaCentavos(usd6: bigint, taxaE6: bigint): bigint { return arredondar(usd6 * taxaE6, 10_000_000_000n); }
export function usd6ParaBrl6(usd6: bigint, taxaE6: bigint): bigint { return arredondar(usd6 * taxaE6, 1_000_000n); }
export function formatCentavos(c: bigint): string { return `${c < 0n ? "−" : ""}R$ ${formatScaled(c < 0n ? -c : c, 2, 2, 2)}`; }
export function formatBrl(usd6: bigint, taxaE6: bigint): string { return formatCentavos(usd6ParaCentavos(usd6, taxaE6)); }
export function formatTaxa(taxaE6: bigint): string { return `R$ ${formatScaled(taxaE6, 6, 4, 4)}`; }
export function dataSaoPaulo(unixSeconds: number): string { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(unixSeconds * 1000)); }
