/**
 * Parâmetros iniciais por índice de fundo, copiados de contracts/script/Deploy.s.sol (_createDemoFunds/_params:
 * LOCKUP_SECONDS = 180; fundos 0 e 1 usam SEEDED_MAX_BPS = 5000 (200 cotas a 50%), o fundo 2 usa MAX_BPS = 1000)
 * e de contracts/script/Seed.s.sol (ATTESTED_MAX_USD6 = 100_000e6, aplicada a todos os fundos).
 * Fundos de índice >= 3 foram criados depois do Seed e não são alterados.
 */
const SEED_FUND_PARAMS: { maxBps: number; lockupSeconds: bigint; attestedMaxUsd6: bigint }[] = [
  { maxBps: 5000, lockupSeconds: 180n, attestedMaxUsd6: 100_000_000_000n },
  { maxBps: 5000, lockupSeconds: 180n, attestedMaxUsd6: 100_000_000_000n },
  { maxBps: 1000, lockupSeconds: 180n, attestedMaxUsd6: 100_000_000_000n },
];
export function initialFundParams(fund: number) {
  if (!Number.isInteger(fund) || fund < 0) return undefined;
  return SEED_FUND_PARAMS[fund];
}

