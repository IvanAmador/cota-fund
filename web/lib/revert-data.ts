import type { Hex } from "viem";

const HEX = /^0x[0-9a-fA-F]*$/;

/**
 * Extrai o hex do revert de um erro do viem.
 *
 * No viem, `ContractFunctionRevertedError.data` é o erro JÁ decodificado (objeto) e o hex fica em `raw`;
 * mais abaixo na cadeia de causas, `data` volta a ser o hex. Percorre toda a cadeia e devolve o primeiro
 * hex de selector+argumentos (pelo menos 4 bytes).
 */
export function revertData(error: unknown, depth = 0): Hex | undefined {
  if (!error || typeof error !== "object" || depth > 12) return undefined;
  const node = error as { raw?: unknown; data?: unknown; cause?: unknown };
  for (const candidate of [node.raw, node.data]) {
    if (typeof candidate === "string" && HEX.test(candidate) && candidate.length >= 10) return candidate as Hex;
  }
  return revertData(node.cause, depth + 1);
}
