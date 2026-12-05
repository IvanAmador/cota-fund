export function splitOffers<T extends { status: number }>(orders: readonly T[]): { open: T[]; history: T[] } {
  const open: T[] = [];
  const history: T[] = [];
  for (const order of orders) (order.status === 0 ? open : history).push(order);
  return { open, history };
}
