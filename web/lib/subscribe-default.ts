export function defaultFund(funds: readonly { index: number; supply: bigint; authorized: bigint }[]): number {
  return (funds.find((fund) => fund.supply < fund.authorized) ?? funds[0])?.index ?? 0;
}
