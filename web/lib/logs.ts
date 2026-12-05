import { chain, publicClient } from "@/lib/chain";

/** Bloco do deploy (início das consultas de eventos). No Anvil é 0; nas outras redes é obrigatório. */
export function deploymentBlock(): bigint {
  const configured = process.env.NEXT_PUBLIC_DEPLOY_BLOCK;
  if (configured && /^\d+$/.test(configured)) return BigInt(configured);
  if (chain.id === 31337) return 0n;
  throw new Error("Configure NEXT_PUBLIC_DEPLOY_BLOCK com o bloco de deploy.");
}

type Fetcher<T> = (fromBlock: bigint, toBlock: bigint | "latest") => Promise<T[]>;

const RANGE_ERROR = /block range|range|too many|limit|10000|20000|exceed/i;

/** Extrai o limite de intervalo informado pelo RPC. */
export function rangeHint(message: string): number | null {
  const match = /(?:up to|limited to)(?: a)? (\d+)(?: block)? range|(\d+) block range|(?:maximum|max) block range\s*:?\s*(\d+)|block range of\s+(\d+)|range is\s+(\d+)\s+blocks?\b/i.exec(message);
  const value = Number(match?.[1] ?? match?.[2] ?? match?.[3] ?? match?.[4] ?? match?.[5]);
  return Number.isInteger(value) && value > 0 ? value : null;
}

function errorText(error: unknown): string {
  const parts: string[] = [];
  for (let current = error as { message?: string; details?: string; cause?: unknown } | undefined, depth = 0; current && depth < 5; depth++) {
    if (current.message) parts.push(current.message);
    if (current.details) parts.push(current.details);
    current = current.cause as typeof current;
  }
  return parts.join(" ");
}

// O fetcher não expõe o host; o aprendizado é compartilhado entre RPCs no processo.
let largestAccepted: bigint | null = null;
let smallestRejected: bigint | null = null;
let hintedLimit: bigint | null = null;

export function resetLogsLearning(): void {
  largestAccepted = null;
  smallestRejected = null;
  hintedLimit = null;
}

/**
 * `getLogs` que sobrevive a RPCs com limite de intervalo (Alchemy grátis: 10 blocos; sepolia.base.org: 200).
 * Usa o limite informado pelo RPC ou divide intervalos recusados sem dica.
 */
export async function collectLogs<T>(fetcher: Fetcher<T>, fromBlock: bigint = deploymentBlock(), toBlock: bigint | "latest" = "latest"): Promise<T[]> {
  let calls = 0;
  const fetchPage = (from: bigint, to: bigint | "latest") => {
    if (calls >= 150) throw new Error("Consulta de eventos grande demais.");
    calls++;
    return fetcher(from, to);
  };
  let end: bigint;
  let step = hintedLimit ?? largestAccepted;
  if (step === null) {
    try {
      return await fetchPage(fromBlock, toBlock);
    } catch (error) {
      const text = errorText(error);
      if (!RANGE_ERROR.test(text)) throw error;
      end = toBlock === "latest" ? await publicClient().getBlockNumber() : toBlock;
      const size = end - fromBlock + 1n;
      if (size <= 1n) throw error;
      const hint = rangeHint(text);
      if (hint !== null) {
        step = BigInt(hint);
        hintedLimit = hintedLimit === null || step < hintedLimit ? step : hintedLimit;
      }
      else {
        if (smallestRejected === null || size < smallestRejected) smallestRejected = size;
        if (largestAccepted !== null && largestAccepted >= smallestRejected) largestAccepted = null;
        step = (size + 1n) / 2n;
      }
    }
  } else {
    end = toBlock === "latest" ? await publicClient().getBlockNumber() : toBlock;
  }

  type Page = { from: bigint; to: bigint };
  const pages: Page[] = [];
  for (let start = fromBlock; start <= end; start += step) {
    pages.push({ from: start, to: start + step - 1n < end ? start + step - 1n : end });
  }
  const completed: Array<Page & { logs: T[] }> = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, pages.length) }, async () => {
    while (cursor < pages.length) {
      const page = pages[cursor++];
      const size = page.to - page.from + 1n;
      try {
        const logs = await fetchPage(page.from, page.to);
        completed.push({ ...page, logs });
        if (smallestRejected !== null && size < smallestRejected && (largestAccepted === null || size > largestAccepted)) largestAccepted = size;
      } catch (error) {
        const text = errorText(error);
        if (!RANGE_ERROR.test(text) || size <= 1n) throw error;
        const hint = rangeHint(text);
        if (hint !== null && (hintedLimit === null || BigInt(hint) < hintedLimit)) hintedLimit = BigInt(hint);
        if (hint === null) {
          if (smallestRejected === null || size < smallestRejected) smallestRejected = size;
          if (largestAccepted !== null && largestAccepted >= smallestRejected) largestAccepted = null;
        }
        const nextStep = hint === null ? (size + 1n) / 2n : BigInt(hint);
        if (nextStep >= size) throw error;
        for (let start = page.from; start <= page.to; start += nextStep) {
          pages.push({ from: start, to: start + nextStep - 1n < page.to ? start + nextStep - 1n : page.to });
        }
      }
    }
  });
  await Promise.all(workers);
  completed.sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : 0);
  return completed.flatMap((page) => page.logs);
}
