// Custo médio e resultado não realizado de uma posição. Tudo em bigint; valores em usd6; cotas inteiras.
// Cotas sem preço conhecido (recebidas por transferência) ficam fora do custo: o resultado cobre só as cotas
// com custo conhecido e a posição é marcada como parcial. Nada é extrapolado.

export type CostEvent =
  | { kind: "buy"; qty: bigint; amountUsd6: bigint; block: bigint; logIndex: number; timestamp?: number }
  | { kind: "out"; qty: bigint; block: bigint; logIndex: number }
  | { kind: "in_unpriced"; qty: bigint; block: bigint; logIndex: number };

export type PositionCost = {
  pricedQty: bigint;
  costUsd6: bigint;
  avgCostUsd6: bigint | null;
  unpricedQty: bigint;
  partial: boolean;
};

export type PositionPnl = {
  valueUsd6: bigint;
  pricedValueUsd6: bigint;
  costUsd6: bigint;
  pnlUsd6: bigint;
  pctBps: bigint | null;
  partial: boolean;
};

const min = (a: bigint, b: bigint) => (a < b ? a : b);

// Divisão inteira com arredondamento meia-acima sobre o valor absoluto, sinal reaplicado (empate vai para longe de zero).
function roundHalfAway(numerator: bigint, denominator: bigint): bigint | null {
  if (denominator <= 0n) return null;
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const rounded = (2n * abs + denominator) / (2n * denominator);
  return negative ? -rounded : rounded;
}

export function costBasis(events: readonly CostEvent[], balance: bigint): PositionCost {
  const ordered = [...events].sort((a, b) => (a.block === b.block ? a.logIndex - b.logIndex : a.block < b.block ? -1 : 1));
  let priced = 0n;
  let cost = 0n;
  let unpriced = 0n;
  for (const event of ordered) {
    if (event.kind === "buy") {
      priced += event.qty;
      cost += event.amountUsd6;
    } else if (event.kind === "in_unpriced") {
      unpriced += event.qty;
    } else {
      const fromUnpriced = min(event.qty, unpriced);
      unpriced -= fromUnpriced;
      const rest = min(event.qty - fromUnpriced, priced);
      if (rest > 0n) {
        cost -= (cost * rest) / priced;
        priced -= rest;
      }
    }
  }
  const safeBalance = balance < 0n ? 0n : balance;
  if (priced > safeBalance) {
    cost = priced > 0n ? (cost * safeBalance) / priced : 0n;
    priced = safeBalance;
  }
  unpriced = min(unpriced, safeBalance - priced);
  return {
    pricedQty: priced,
    costUsd6: cost,
    avgCostUsd6: priced > 0n ? cost / priced : null,
    unpricedQty: unpriced,
    partial: unpriced > 0n || safeBalance > priced,
  };
}

export function positionPnl(balance: bigint, navUsd6: bigint, cost: PositionCost): PositionPnl {
  const pricedValueUsd6 = cost.pricedQty * navUsd6;
  const pnlUsd6 = pricedValueUsd6 - cost.costUsd6;
  return {
    valueUsd6: balance * navUsd6,
    pricedValueUsd6,
    costUsd6: cost.costUsd6,
    pnlUsd6,
    pctBps: roundHalfAway(pnlUsd6 * 10_000n, cost.costUsd6),
    partial: cost.partial || balance > cost.pricedQty,
  };
}

export function sumPositions(items: readonly PositionPnl[]): PositionPnl {
  const total = items.reduce(
    (acc, item) => ({
      valueUsd6: acc.valueUsd6 + item.valueUsd6,
      pricedValueUsd6: acc.pricedValueUsd6 + item.pricedValueUsd6,
      costUsd6: acc.costUsd6 + item.costUsd6,
      pnlUsd6: acc.pnlUsd6 + item.pnlUsd6,
      partial: acc.partial || item.partial,
    }),
    { valueUsd6: 0n, pricedValueUsd6: 0n, costUsd6: 0n, pnlUsd6: 0n, partial: false },
  );
  return { ...total, pctBps: roundHalfAway(total.pnlUsd6 * 10_000n, total.costUsd6) };
}
