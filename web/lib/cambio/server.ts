import { dataSaoPaulo, parseTaxaE6 } from "./convert";
import type { Cotacao, TaxaDia } from "./types";

const MINUTO = 60_000, CACHE = 5 * MINUTO, DIA = 24 * 60 * MINUTO;
let historicosAtivos = 0;
const fila: (() => void)[] = [];
async function comVaga<T>(fn: () => Promise<T>): Promise<T> {
  if (historicosAtivos >= 3) await new Promise<void>((resolve) => fila.push(resolve));
  else historicosAtivos++;
  try { return await fn(); } finally { const proximo = fila.shift(); if (proximo) proximo(); else historicosAtivos--; }
}
export function criarServicoCambio(deps: { fetch?: typeof fetch; now?: () => number; apiKey?: () => string | undefined } = {}) {
  const buscar = deps.fetch ?? fetch, now = deps.now ?? Date.now, apiKey = deps.apiKey ?? (() => process.env.AWESOMEAPI_KEY);
  let ultimo: Extract<Cotacao, { taxaE6: string }> | null = null;
  let falha = -Infinity, pendente: Promise<Cotacao> | null = null;
  const historicoCache = new Map<string, { valor: TaxaDia; obtido: number }>();
  const historicoFalha = new Map<string, number>();
  const historicoPendente = new Map<string, Promise<TaxaDia>>();
  async function json(url: string): Promise<unknown> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("timeout")); }, 4000); });
    try {
      return await Promise.race([(async () => {
        const key = apiKey();
        const response = await buscar(url, { cache: "no-store", signal: controller.signal, headers: key ? { "x-api-key": key } : {} });
        if (!response.ok || Number(response.headers.get("content-length")) > 65536) throw new Error("resposta inválida");
        const reader = response.body?.getReader();
        if (!reader) throw new Error("corpo ausente");
        const chunks: Uint8Array[] = []; let size = 0;
        while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 65536) { void reader.cancel(); throw new Error("corpo grande"); } chunks.push(value); }
        const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      })(), timeout]);
    } finally { if (timer) clearTimeout(timer); }
  }
  function registro(value: unknown): { taxaE6: string; fonteTs: number } | null {
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    if (typeof v.bid !== "string" || typeof v.timestamp !== "string" || !/^\d+$/.test(v.timestamp)) return null;
    const taxa = parseTaxaE6(v.bid), ts = Number(v.timestamp);
    if (taxa === null || !Number.isSafeInteger(ts) || ts * 1000 > now() + 5 * MINUTO) return null;
    return { taxaE6: taxa.toString(), fonteTs: ts };
  }
  function estado(): Cotacao {
    if (!ultimo || now() - ultimo.obtidoEm > DIA) return { estado: "indisponivel" };
    return { ...ultimo, estado: now() - ultimo.obtidoEm < CACHE ? "atual" : "desatualizado" };
  }
  function atual(): Promise<Cotacao> {
    if (pendente) return pendente;
    if ((ultimo && now() - ultimo.obtidoEm < CACHE) || now() - falha < MINUTO) return Promise.resolve(estado());
    pendente = (async () => {
      try {
        const body = await json("https://economia.awesomeapi.com.br/json/last/USD-BRL") as Record<string, unknown>;
        const r = registro(body?.USDBRL);
        if (!r || now() - r.fonteTs * 1000 > 7 * DIA) throw new Error("cotação inválida");
        ultimo = { estado: "atual", ...r, obtidoEm: now() }; falha = -Infinity;
      } catch { falha = now(); }
      return estado();
    })().finally(() => { pendente = null; });
    return pendente;
  }
  function dia(data: string): Promise<TaxaDia> {
    const cached = historicoCache.get(data);
    if (cached && (dataSaoPaulo(cached.obtido / 1000) > data || now() - cached.obtido < CACHE)) return Promise.resolve(cached.valor);
    const existing = historicoPendente.get(data); if (existing) return existing;
    if (now() - (historicoFalha.get(data) ?? -Infinity) < MINUTO) return Promise.resolve(null);
    const promise = comVaga(async () => {
      try {
        const inicio = new Date(`${data}T12:00:00Z`); inicio.setUTCDate(inicio.getUTCDate() - 7);
        const start = inicio.toISOString().slice(0, 10).replaceAll("-", ""), end = data.replaceAll("-", "");
        const body = await json(`https://economia.awesomeapi.com.br/json/daily/USD-BRL/10?start_date=${start}&end_date=${end}`);
        if (!Array.isArray(body)) throw new Error("histórico inválido");
        let melhor: TaxaDia = null;
        for (const entry of body) {
          const r = registro(entry); if (!r) throw new Error("registro inválido");
          const efetiva = dataSaoPaulo(r.fonteTs);
          if (efetiva <= data && efetiva >= inicio.toISOString().slice(0, 10) && (!melhor || efetiva > melhor.dataEfetiva)) melhor = { taxaE6: r.taxaE6, dataEfetiva: efetiva };
        }
        historicoCache.set(data, { valor: melhor, obtido: now() }); historicoFalha.delete(data); return melhor;
      } catch { historicoFalha.set(data, now()); return null; }
    }).finally(() => historicoPendente.delete(data));
    historicoPendente.set(data, promise); return promise;
  }
  return { atual, async historico(datas: string[]) { return Object.fromEntries(await Promise.all(datas.map(async (d) => [d, await dia(d)] as const))); }, retrato(): Cotacao { void atual(); return estado(); } };
}
export const servicoCambio = criarServicoCambio();
