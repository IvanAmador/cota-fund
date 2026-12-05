export interface NavReportInput {
  navUsd6: bigint;
  ts: bigint;
  maxAge: bigint;
  lastNonce: bigint;
  now: bigint;
}

export interface NavReport {
  navUsd6: bigint;
  ts: bigint;
  validUntil: bigint;
  nonce: bigint;
}

export const MAX_NONCE_JUMP = 1_000_000n;
const UINT64_MAX = (1n << 64n) - 1n;

export function buildNavReport(input: NavReportInput): NavReport {
  if (input.navUsd6 <= 0n) throw new Error("O NAV precisa ser maior que zero.");
  if (input.ts > input.now) throw new Error("O horário do relatório não pode estar no futuro.");
  const validUntil = input.ts + input.maxAge;
  if (input.ts > UINT64_MAX || validUntil > UINT64_MAX || input.lastNonce >= UINT64_MAX) {
    throw new Error("O timestamp, a validade ou o nonce excede o limite uint64 do contrato.");
  }
  if (validUntil < input.now) throw new Error("A validade máxima do relatório já expirou.");
  const nonce = input.lastNonce + 1n;
  if (nonce > input.lastNonce + MAX_NONCE_JUMP) throw new Error("O nonce excede o salto máximo aceito pelo oráculo.");
  return { navUsd6: input.navUsd6, ts: input.ts, validUntil, nonce };
}

export function parseFallbackNav(value: string | undefined): bigint {
  if (!value) return 20_000_000n;
  if (!/^\d+$/.test(value)) throw new Error("FALLBACK_NAV_USD6 inválido; informe um inteiro em unidades usd6.");
  const navUsd6 = BigInt(value);
  if (navUsd6 <= 0n) throw new Error("FALLBACK_NAV_USD6 precisa ser maior que zero.");
  return navUsd6;
}
