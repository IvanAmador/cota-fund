import { describe, expect, it } from "vitest";
import { walletHistory, type HistoryContext, type WalletEvent } from "./wallet-history";

const ME = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";
const ZERO = "0x0000000000000000000000000000000000000000";
const USD = "0x3333333333333333333333333333333333333333";
const FUND = "0x4444444444444444444444444444444444444444";
const ctx: HistoryContext = { usd: USD, symbolOf: (a) => (a.toLowerCase() === FUND ? "CBC" : null) };
let seq = 0;
const ev = (name: string, address: string, args: Record<string, unknown>, block: number, tx?: number): WalletEvent => {
  seq += 1;
  return { name: name as WalletEvent["name"], address: address as `0x${string}`, args, blockNumber: BigInt(block), logIndex: seq, hash: `0x${String(tx ?? seq).padStart(64, "0")}` as `0x${string}` };
};

describe("walletHistory", () => {
  it("classifica depósito e queima de tUSD, mais recente primeiro", () => {
    const rows = walletHistory([
      ev("Transfer", USD, { from: ZERO, to: ME, value: 10n }, 1),
      ev("Transfer", USD, { from: ME, to: ZERO, value: 4n }, 2),
    ], ME, ctx);
    expect(rows.map((r) => [r.title, r.usd6])).toEqual([["Queima de tUSD", 4n], ["Depósito de tUSD", 10n]]);
  });
  it("ignora eventos de outras carteiras", () => {
    expect(walletHistory([ev("Transfer", USD, { from: ZERO, to: OTHER, value: 1n }, 1)], ME, ctx)).toEqual([]);
  });
  it("agrupa a subscrição em uma linha só", () => {
    const rows = walletHistory([
      ev("Transfer", USD, { from: ME, to: OTHER, value: 20n }, 3, 900),
      ev("Transfer", FUND, { from: ZERO, to: ME, value: 2n }, 3, 900),
      ev("Subscribed", OTHER, { buyer: ME, qty: 2n, paid: 20n }, 3, 900),
    ], ME, { ...ctx, symbolOf: () => "CBC" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Subscrição · CBC", qty: 2n, usd6: 20n });
  });
  it("mostra compra, venda e eventos de oferta própria", () => {
    const rows = walletHistory([
      ev("OrderCreated", OTHER, { id: 7n, fund: FUND, maker: ME, side: 0, qty: 1n, price: 5n }, 1),
      ev("Settled", OTHER, { id: 7n, fund: FUND, buyer: OTHER, seller: ME, qty: 1n, sellerReceives: 5n, buyerPays: 6n }, 2),
      ev("OrderCancelled", OTHER, { id: 7n, fund: FUND }, 3),
      ev("Settled", OTHER, { id: 8n, fund: FUND, buyer: ME, seller: OTHER, qty: 1n, sellerReceives: 5n, buyerPays: 6n }, 4),
    ], ME, ctx);
    expect(rows.map((r) => r.title)).toEqual(["Compra no mercado · CBC", "Oferta #7 cancelada · CBC", "Venda no mercado · CBC", "Oferta #7 de venda criada · CBC"]);
    expect(rows[0].usd6).toBe(6n);
    expect(rows[2].usd6).toBe(5n);
  });
  it("mostra recusas ao autor e confirma mudanças do emissor", () => {
    const refusal = ev("SettlementRefused", OTHER, { id: 9n, fund: FUND }, 3);
    const rows = walletHistory([refusal, ev("Revoked", OTHER, { who: ME }, 2), ev("Frozen", OTHER, { who: ME, frozen: true }, 1), ev("Approval", USD, { owner: ME }, 4)], ME, { ...ctx, senderOf: (hash) => hash === refusal.hash ? ME : undefined });
    expect(rows.map((row) => row.tone)).toEqual(["bloqueado", "permitido", "permitido"]);
    expect(walletHistory([refusal], OTHER, ctx)).toEqual([]);
  });
  it("respeita o limite", () => {
    const logs = Array.from({ length: 15 }, (_, i) => ev("Transfer", USD, { from: ZERO, to: ME, value: 1n }, i + 1));
    expect(walletHistory(logs, ME, ctx, 10)).toHaveLength(10);
  });
});
