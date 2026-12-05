import { getAddress, isAddress, type Address } from "viem";
import type { ReadDeps } from "./deps";
import { toJson } from "./serialize";

export async function getWalletSummaryTool(deps: ReadDeps, input: { address: Address }) {
  if (!isAddress(input.address)) return { status: "unverified" as const };
  try {
    const address = getAddress(input.address);
    const catalog = await deps.catalog();
    if (!catalog.length) return { status: "unverified" as const };
    const [allowances, positions] = await Promise.all([
      deps.allowances(catalog[0].index, address),
      Promise.all(catalog.map(async fund => {
        const { balance, released, nextRelease, nav } = await deps.wallet(fund.index, address);
        return { ...fund, balance, released, locked: balance - released, nextRelease, ...(nav.fresh ? { navUsd6: nav.usd6, valorEstimadoUsd6: balance * nav.usd6 } : {}) };
      })),
    ]);
    const patrimonioTotalUsd6 = positions.every(position => position.valorEstimadoUsd6 !== undefined)
      ? allowances.usdBalance + positions.reduce((total, position) => total + position.valorEstimadoUsd6!, 0n)
      : undefined;
    return toJson({ usdBalance: allowances.usdBalance, asOf: Date.now(), funds: positions, ...(patrimonioTotalUsd6 !== undefined ? { patrimonioTotalUsd6 } : {}) });
  } catch {
    return { status: "unverified" as const };
  }
}
