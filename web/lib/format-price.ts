export function formatScaled(value: bigint, decimals: number, minFraction: number, maxFraction: number): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new RangeError("Decimais inválidos");
  const negative = value < 0n;
  let absolute = negative ? -value : value;
  if (decimals > maxFraction) { const divisor = 10n ** BigInt(decimals - maxFraction); absolute = (absolute + divisor / 2n) / divisor; }
  else absolute *= 10n ** BigInt(maxFraction - decimals);
  const scale = 10n ** BigInt(maxFraction);
  const whole = (absolute / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  let fraction = (absolute % scale).toString().padStart(maxFraction, "0");
  while (fraction.length > minFraction && fraction.endsWith("0")) fraction = fraction.slice(0, -1);
  return `${negative && absolute !== 0n ? "-" : ""}${whole}${fraction ? `,${fraction}` : ""}`;
}
export function formatPrice(value: bigint, decimals = 8): string { return `US$ ${formatScaled(value, decimals, 2, 6)}`; }
