import { createTransport, fallback, http, type Transport } from "viem";

type State = { active: number; queue: Array<() => void>; cache: Map<string, { value: unknown; expires: number }>; pending: Map<string, Promise<unknown>> };
const endpoints = new Map<string, State>();
const ttl: Record<string, number> = { eth_call: 2000, eth_getLogs: 2000, eth_getBalance: 2000, eth_getBlockByNumber: 2000, eth_blockNumber: 1000, eth_chainId: 1000 };

function details(error: unknown) {
  let current = error;
  const seen = new Set<unknown>();
  let message = "";
  const codes: number[] = [], statuses: number[] = [];
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const item = current as { message?: unknown; shortMessage?: unknown; code?: unknown; status?: unknown; cause?: unknown };
    message += ` ${String(item.message ?? "")} ${String(item.shortMessage ?? "")}`;
    if (typeof item.code === "number") codes.push(item.code);
    if (typeof item.status === "number") statuses.push(item.status);
    current = item.cause;
  }
  return { message: message.toLowerCase(), codes, statuses };
}
/** Erro de execução (revert etc.): outro RPC daria a mesma resposta, então o fallback não deve tentar o próximo. */
function execution(error: unknown) {
  const { message, codes } = details(error);
  return /revert/.test(message) || codes.some((code) => [-32003, 4001, 5000, 5003].includes(code));
}
/** Sem novas tentativas: execução ou intervalo de getLogs (o chamador pagina). */
function rangeError(error: unknown) {
  return /\brange\b/.test(details(error).message);
}
function terminal(error: unknown) {
  return execution(error) || rangeError(error);
}
function retryable(error: unknown) {
  if (terminal(error)) return false;
  const { message, codes, statuses } = details(error);
  return statuses.some((s) => s === 429 || s === 408 || (s >= 500 && s < 600)) || codes.some((c) => [429, -32005, -32007].includes(c)) || /failed to fetch|timed?\s*out|timeout|exceeded compute units|too many requests/.test(message);
}

/** Endpoint state is shared by public and wallet clients. */
export function resilientHttp(url: string, timeout: number): Transport {
  let state = endpoints.get(url);
  if (!state) {
    state = { active: 0, queue: [], cache: new Map(), pending: new Map() };
    endpoints.set(url, state);
  }
  const endpoint = state;
  const transport = http(url, { retryCount: 0, timeout });
  return (options) => {
    const underlying = transport({ ...options, timeout, retryCount: 0 });
    return createTransport({ key: "resilient-http", name: "Resilient HTTP", type: "http", retryCount: 0,
      async request(args, requestOptions) {
        const duration = ttl[args.method];
        const key = duration && !requestOptions?.signal ? JSON.stringify([args.method, args.params ?? []]) : undefined;
        if (key) {
          const now = Date.now();
          for (const [k, entry] of endpoint.cache) if (entry.expires <= now) endpoint.cache.delete(k);
          const cached = endpoint.cache.get(key);
          if (cached) return cached.value as never;
          const pending = endpoint.pending.get(key);
          if (pending) return pending as never;
        }
        const run = async () => {
          for (let attempt = 0; ; attempt++) {
            if (endpoint.active >= 4) await new Promise<void>((resolve) => endpoint.queue.push(resolve));
            else endpoint.active++;
            try {
              const value = await underlying.request(args, requestOptions);
              // Depois de enviar ou confirmar uma transação o estado mudou: descarta todo cache de leitura.
              if (args.method === "eth_sendRawTransaction" || (args.method === "eth_getTransactionReceipt" && value)) {
                for (const other of endpoints.values()) other.cache.clear();
              }
              if (key) {
                if (endpoint.cache.size >= 1000) endpoint.cache.delete(endpoint.cache.keys().next().value!);
                endpoint.cache.set(key, { value, expires: Date.now() + duration });
              }
              return value;
            } catch (error) {
              if (attempt >= 2 || !retryable(error)) throw error;
            } finally {
              const next = endpoint.queue.shift();
              if (next) next(); else endpoint.active--;
            }
            await new Promise((resolve) => setTimeout(resolve, 300 * 2 ** attempt * (0.5 + Math.random())));
          }
        };
        const promise = run();
        if (key) endpoint.pending.set(key, promise);
        try { return await promise as never; }
        finally { if (key) endpoint.pending.delete(key); }
      },
    }, { url });
  };
}

/**
 * Leituras com reserva; `eth_getLogs` vai só ao primeiro RPC (o que aceita intervalos grandes).
 * O reserva público (sepolia.base.org) limita getLogs a 200 blocos: se uma falha passageira do primário
 * levasse a consulta até ele, o limite de 200 seria aprendido para o processo inteiro e toda varredura
 * desde o deploy passaria do teto de páginas ("Consulta de eventos grande demais") até recarregar.
 * Requisito de configuração: o primeiro item de NEXT_PUBLIC_RPC_URLS precisa aceitar getLogs com intervalo grande
 * (PublicNode: 50.000 blocos). Sem reserva para eventos: se o primário cair, as telas de histórico mostram o erro.
 */
export function resilientTransport(urls: string[], timeout: number): Transport {
  const reads = fallback(urls.map((url) => resilientHttp(url, timeout)), { retryCount: 0, shouldThrow: terminal });
  if (urls.length < 2) return reads;
  const logs = resilientHttp(urls[0], timeout);
  return (options) => {
    const readTransport = reads(options);
    const logsTransport = logs({ ...options, retryCount: 0 });
    return createTransport({ key: "resilient-rpc", name: "Resilient RPC", type: "fallback", retryCount: 0,
      async request(args, requestOptions) {
        const target = args.method === "eth_getLogs" ? logsTransport : readTransport;
        return await target.request(args, requestOptions) as never;
      },
    }, { transports: readTransport.value?.transports });
  };
}
