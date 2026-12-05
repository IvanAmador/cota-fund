import { getAddress, isAddress, type Address } from "viem";
import { explain, montarPrevia, type LinhaPrevia } from "@/lib/explain";
import type { ReadDeps } from "./deps";

export type PreviewResult =
  | { status: "ok"; operation?: { symbol: string; quantity: string; from: string; to: string }; allowed: boolean; lines: LinhaPrevia[]; failures: { code: number; name: string; message: string; action: string }[] }
  | { status: "unverified"; message: "Não foi possível verificar." | "Entrada inválida." };

export async function previewTransferTool(deps: ReadDeps, a: { fundIndex: number; from: Address; to: Address; quantity: string }): Promise<PreviewResult> {
  if (!Number.isInteger(a.fundIndex) || !isAddress(a.from) || !isAddress(a.to) || !/^[1-9]\d{0,17}$/.test(a.quantity)) return { status: "unverified", message: "Entrada inválida." };
  try {
    const fund = (await deps.catalog()).find((item) => item.index === a.fundIndex);
    if (!fund) return { status: "unverified", message: "Entrada inválida." };
    const failures = await deps.preview(a.fundIndex, getAddress(a.from), getAddress(a.to), BigInt(a.quantity));
    return { status: "ok", operation: { symbol: fund.symbol, quantity: a.quantity, from: getAddress(a.from), to: getAddress(a.to) }, allowed: failures.length === 0, lines: montarPrevia(failures), failures: failures.map(({ code, data }) => { const detail = explain(code, data); return { code, name: detail.name, message: detail.mensagem, action: detail.acao }; }) };
  } catch {
    return { status: "unverified", message: "Não foi possível verificar." };
  }
}
