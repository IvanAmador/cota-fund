export const DEVIATION_LIMIT_BPS = 5000;

export function priceFromNav(nav: bigint, deviationBps: number): bigint {
  return nav * BigInt(10000 + deviationBps) / 10000n;
}

export function validitySeconds(validity: "1h" | "24h" | "7d"): bigint {
  return { "1h": 3600n, "24h": 86400n, "7d": 604800n }[validity];
}
