/** Mesma origem: sem Origin passa (chamadas fora do navegador); com Origin, o host deve ser o do pedido. */
export function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

/** Teto global de onboardings por hora (env ONBOARD_MAX_PER_HOUR; padrão 30). */
export function onboardMaxPerHour(raw: string | undefined): number {
  const value = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isInteger(value) && value > 0 ? value : 30;
}

const HOUR_MS = 3_600_000;

/** Janela deslizante de uma hora; só registra o hit quando permitido. */
export function allowGlobalOnboard(hits: number[], now: number, max: number): { allowed: boolean; hits: number[] } {
  const active = hits.filter((time) => now - time < HOUR_MS);
  if (active.length >= max) return { allowed: false, hits: active };
  return { allowed: true, hits: [...active, now] };
}
