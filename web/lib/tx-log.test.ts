import { describe, expect, it } from "vitest";
import { isTxHash } from "./tx-log";
import { reportOracleTxs } from "./auto-renew";
import { explorerTx } from "./chain";

const H1 = `0x${"a".repeat(64)}` as const;
const H2 = `0x${"b".repeat(64)}` as const;

describe("tx links", () => {
  it("valida hash de transação", () => {
    expect(isTxHash(H1)).toBe(true);
    expect(isTxHash("0x123")).toBe(false);
    expect(isTxHash(undefined)).toBe(false);
  });
  it("entrega cada hash do oráculo com rótulo e ignora lixo", () => {
    const seen: [string, string][] = [];
    reportOracleTxs({ hashes: [H1, "x"], feedHashes: [H2] }, (label, hash) => seen.push([label, hash]));
    expect(seen).toEqual([["Renovar NAV fallback do fundo (1)", H1], ["Renovar feed simulado (1)", H2]]);
    expect(() => reportOracleTxs(null, () => undefined)).not.toThrow();
  });
  it("link do explorador só existe fora do Anvil", () => {
    const link = explorerTx(H1);
    if (process.env.NEXT_PUBLIC_CHAIN_ID === "31337") expect(link).toBeNull();
    else expect(link).toBe(`https://sepolia.basescan.org/tx/${H1}`);
  });
});
