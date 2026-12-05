const taxas = new Map<string, number[]>();
export function permitir(chave: string, agora: number): boolean {
  for (const [key, times] of taxas) if (times.every((time) => agora - time >= 60_000)) taxas.delete(key);
  const active = (taxas.get(chave) ?? []).filter((time) => agora - time < 60_000);
  if (active.length >= 20) return false;
  taxas.set(chave, [...active, agora]); return true;
}
