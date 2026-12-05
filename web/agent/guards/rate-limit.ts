export function createIpLimiter(maxPerMinute: number, now: () => number = Date.now) {
  const maxKeys = 1000;
  const sweepInterval = 100;
  const requests = new Map<string, number[]>();
  let calls = 0;
  function sweep(time: number) {
    for (const [ip, hits] of requests) {
      if (!hits.some((timestamp) => timestamp > time - 60000)) requests.delete(ip);
    }
  }
  return {
    allow(ip: string): boolean {
      const time = now();
      calls++;
      if (calls % sweepInterval === 0) sweep(time);
      const recent = (requests.get(ip) ?? []).filter((timestamp) => timestamp > time - 60000);
      if (recent.length === 0) requests.delete(ip);
      if (!requests.has(ip) && requests.size >= maxKeys) {
        sweep(time);
        if (requests.size >= maxKeys) return false;
      }
      if (recent.length >= maxPerMinute) { requests.set(ip, recent); return false; }
      recent.push(time);
      requests.set(ip, recent);
      return true;
    },
  };
}

export function clientIp(headers: Headers, trustedHops = 1): string {
  const forwarded = headers.get("x-forwarded-for");
  if (!forwarded || !Number.isInteger(trustedHops) || trustedHops < 1) return "unknown";
  const entries = forwarded.split(",").map((entry) => entry.trim());
  const ip = entries[entries.length - trustedHops];
  return ip && ip.length <= 64 ? ip : "unknown";
}
