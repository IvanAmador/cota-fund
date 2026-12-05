import { getAddress, isAddress, type Address } from "viem";
import type { ReadDeps, WalletPosition } from "./deps";
import { toJson } from "./serialize";

export async function getWalletPositionTool(deps: ReadDeps, a: { fundIndex: number; address: Address }): Promise<WalletPosition | { status: "unverified"; message: string }> {
  if (!Number.isInteger(a.fundIndex) || !isAddress(a.address)) return { status: "unverified", message: "Entrada inválida." };
  try {
    if (!(await deps.catalog()).some((fund) => fund.index === a.fundIndex)) return { status: "unverified", message: "Entrada inválida." };
    const address = getAddress(a.address);
    const { balance, released, nextRelease } = await deps.wallet(a.fundIndex, address);
    return toJson({ fundIndex: a.fundIndex, address, balance, released, locked: balance - released, nextRelease });
  } catch {
    return { status: "unverified", message: "Não foi possível verificar." };
  }
}
