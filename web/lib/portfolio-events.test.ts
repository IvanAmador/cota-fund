import { describe, expect, it } from "vitest";
import { classifyTransfers } from "./portfolio-events";

const address = "0x1234567890123456789012345678901234567890" as const;
const transfer = (qty: bigint) => ({ txHash: "0xabc", qty, block: 1n, logIndex: 1 });
const buy = { kind: "buy" as const, txHash: "0xabc", qty: 10n, amountUsd6: 100n, block: 1n, logIndex: 2 };
const classify = (qty: bigint, buys: typeof buy[] = []) => classifyTransfers({ address, transfersIn: [transfer(qty)], transfersOut: [], buys });
describe("classifyTransfers", () => {
  it("reconcilia emissão e subscrição", () => { expect(classify(10n, [buy])).toEqual([{ kind: "buy", qty: 10n, amountUsd6: 100n, block: 1n, logIndex: 2 }]); });
  it("marca entrada sem compra", () => { expect(classify(15n)).toEqual([{ kind: "in_unpriced", qty: 15n, block: 1n, logIndex: 1 }]); });
  it("marca apenas o excesso sem preço", () => { expect(classify(15n, [buy])).toContainEqual({ kind: "in_unpriced", qty: 5n, block: 1n, logIndex: 1 }); });
  it("registra saídas", () => { expect(classifyTransfers({ address, transfersIn: [], buys: [], transfersOut: [{ qty: 4n, block: 2n, logIndex: 3 }] })).toEqual([{ kind: "out", qty: 4n, block: 2n, logIndex: 3 }]); });
});
