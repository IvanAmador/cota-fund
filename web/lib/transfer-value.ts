import { formatBrl } from "./cambio/convert";
import { cotas } from "./format";
import { formatUsd6 } from "./subscribe-view";

export function formatTransferValue(qty: bigint, nav?: { usd6: bigint; fresh: boolean }, taxaE6?: bigint | null): string {
  if (!nav?.fresh) return "NAV indisponível — valor não estimado";
  const price = formatUsd6(nav.usd6);
  return `Valor estimado: ${formatUsd6(qty * nav.usd6)}${taxaE6 != null ? ` (${formatBrl(qty * nav.usd6, taxaE6)})` : ""} (${cotas(qty)} × ${price} NAV)`;
}
