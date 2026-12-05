import { describe, expect, it } from "vitest";
import { acceptApprovalPlan, buyerPays, isOpenNow, needsApproval, offerApprovalPlan, requiredShareAllowance, requiredUsdAllowance, type OrderLike } from "./market-allowance";

const x = "0x0000000000000000000000000000000000000001" as const;
const y = "0x0000000000000000000000000000000000000002" as const;
const order = (values: Partial<OrderLike> = {}): OrderLike => ({ fund: x, side: 0, qty: 5n, price: 1n, status: 0, expiresAt: 100n, ...values });

describe("autorizações de ofertas", () => {
  it("preserva a cobertura das ofertas abertas ao aceitar", () => {
    const open = [order(), order({ side: 1, price: 2n })];
    expect(acceptApprovalPlan({ buying: false, fund: x, qty: 4n, buyerPays: 3n, open, spreadBps: 100, allowance: 4n, nowSec: 100 })).toEqual({ required: 9n, needsApproval: true });
    expect(acceptApprovalPlan({ buying: true, fund: x, qty: 4n, buyerPays: 3n, open, spreadBps: 100, allowance: 14n, nowSec: 100 })).toEqual({ required: 14n, needsApproval: false });
  });
  it("planeja o total e verifica a autorização para cada lado", () => {
    const open = [order(), order({ side: 1, fund: y, price: 2n })];
    expect(offerApprovalPlan({ side: "sell", fund: x, qty: 4n, price: 1n, open, spreadBps: 100, allowance: 9n, nowSec: 100 })).toEqual({ required: 9n, needsApproval: false });
    expect(offerApprovalPlan({ side: "buy", fund: x, qty: 1n, price: 1n, open, spreadBps: 100, allowance: 2n, nowSec: 100 })).toEqual({ required: 13n, needsApproval: true });
  });
  it("arredonda o spread para cima", () => {
    expect(buyerPays(1_000_001n, 100)).toBe(1_010_002n);
    expect(buyerPays(1_000_001n, 0)).toBe(1_000_001n);
  });
  it("considera aberta até o segundo de expiração inclusive", () => {
    expect(isOpenNow(order(), 100)).toBe(true);
    expect(isOpenNow(order(), 101)).toBe(false);
    expect(isOpenNow(order({ status: 1 }), 100)).toBe(false);
  });
  it("soma apenas vendas abertas do fundo", () => {
    const orders = [order(), order({ qty: 3n }), order({ fund: y }), order({ side: 1 }), order({ expiresAt: 99n }), order({ status: 1 }), order({ status: 2 })];
    expect(requiredShareAllowance(orders, x, 4n, 100)).toBe(12n);
  });
  it("soma compras abertas de fundos diferentes com arredondamento por ordem", () => {
    const orders = [order({ side: 1, qty: 1n }), order({ side: 1, fund: y, qty: 1n }), order(), order({ side: 1, status: 1 })];
    expect(requiredUsdAllowance(orders, 100, 3n, 100)).toBe(7n);
  });
  it("pede aprovação apenas quando insuficiente", () => {
    expect(needsApproval(5n, 5n)).toBe(false);
    expect(needsApproval(4n, 5n)).toBe(true);
    expect(needsApproval(6n, 5n)).toBe(false);
  });
});
