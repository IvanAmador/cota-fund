export interface SubscribeSnapshot {
  qty: bigint;
  usdBalance?: bigint;
  navUsd6: bigint;
  navFresh: boolean;
  navSource: number;
  navTs: bigint;
  now: bigint;
  attestedMaxUsd6: bigint;
  attestationValid: boolean;
  validUntil: bigint;
  supply: bigint;
  /** Cotas autorizadas do fundo (teto de emissão). */
  authorizedShares: bigint;
  approved: boolean;
  complianceFailure?: SubscribeComplianceFailure;
  /** Pesos-alvo dos ativos em pontos-base, na ordem do fundo; o resto vai para o caixa. */
  weightsBps?: readonly number[];
}

export interface SubscribeComplianceFailure {
  code: number;
  data: bigint;
}

export type SubscribeBlock = "INVALID_QUANTITY" | "ORACLE_STALE" | "ORACLE_FALLBACK" | "ATTESTATION_EXPIRED" | "CAPACITY_EXCEEDED" | "OVER_COLLATERAL" | "PERSONA_NOT_APPROVED" | "COMPLIANCE" | "INSUFFICIENT_TUSD" | null;

export interface SubscribeAllocation {
  /** Parte do pagamento aplicada em cada ativo, em tUSD (6 casas), truncada como no contrato. */
  assetUsd6: bigint[];
  assetPercents: number[];
  /** O restante (caixa-alvo mais a poeira do truncamento). */
  cashUsd6: bigint;
  cashPercent: number;
}

export interface SubscribeCalculation {
  remainingShares: bigint;
  priceUsd6: bigint;
  paymentUsd6: bigint;
  issuedAfterUsd6: bigint;
  headroomAfterUsd6: bigint;
  headroomAfterShares: bigint;
  currentIssuedUsd6: bigint;
  block: SubscribeBlock;
  complianceFailure?: SubscribeComplianceFailure;
  allocation: SubscribeAllocation;
}

export function calculateSubscription(input: SubscribeSnapshot): SubscribeCalculation {
  const paymentUsd6 = input.qty > 0n ? input.qty * input.navUsd6 : 0n;
  const currentIssuedUsd6 = input.supply * input.navUsd6;
  const issuedAfterUsd6 = (input.supply + (input.qty > 0n ? input.qty : 0n)) * input.navUsd6;
  const headroomAfterUsd6 = input.attestedMaxUsd6 > issuedAfterUsd6 ? input.attestedMaxUsd6 - issuedAfterUsd6 : 0n;
  const headroomAfterShares = input.navUsd6 > 0n ? headroomAfterUsd6 / input.navUsd6 : 0n;
  const remainingShares = input.authorizedShares > input.supply ? input.authorizedShares - input.supply : 0n;
  const weights = input.weightsBps ?? [];
  const assetUsd6 = weights.map((weight) => (paymentUsd6 * BigInt(weight)) / 10_000n);
  const cashUsd6 = paymentUsd6 - assetUsd6.reduce((sum, value) => sum + value, 0n);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const allocation: SubscribeAllocation = {
    assetUsd6,
    assetPercents: weights.map((weight) => weight / 100),
    cashUsd6,
    cashPercent: (10_000 - totalWeight) / 100,
  };
  let block: SubscribeBlock = null;
  if (input.qty <= 0n) block = "INVALID_QUANTITY";
  else if (!input.navFresh || input.navUsd6 <= 0n) block = "ORACLE_STALE";
  else if (input.navSource !== 1) block = "ORACLE_FALLBACK";
  else if (!input.attestationValid || input.now > input.validUntil) block = "ATTESTATION_EXPIRED";
  else if (input.supply + input.qty > input.authorizedShares) block = "CAPACITY_EXCEEDED";
  else if (issuedAfterUsd6 > input.attestedMaxUsd6) block = "OVER_COLLATERAL";
  else if (!input.approved) block = "PERSONA_NOT_APPROVED";
  else if (input.complianceFailure) block = "COMPLIANCE";
  else if (input.usdBalance !== undefined && input.usdBalance < paymentUsd6) block = "INSUFFICIENT_TUSD";
  return { remainingShares, allocation, priceUsd6: input.navUsd6, paymentUsd6, issuedAfterUsd6, headroomAfterUsd6, headroomAfterShares, currentIssuedUsd6, block, complianceFailure: input.complianceFailure };
}

/** Limite de pagamento da subscrição: valor calculado + 0,5% (arredondado para cima), para o NAV poder subir um pouco até o bloco. */
export function subscriptionMaxPayment(paymentUsd6: bigint): bigint {
  return (paymentUsd6 * 1005n + 999n) / 1000n;
}

export function formatUsd6(value: bigint): string {
  const negativo = value < 0n;
  value = negativo ? -value : value;
  const whole = value / 1_000_000n;
  const cents = (value % 1_000_000n) / 10_000n;
  return `${negativo ? "-" : ""}US$ ${whole.toLocaleString("pt-BR")},${cents.toString().padStart(2, "0")}`;
}
