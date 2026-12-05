import { explain } from "@/lib/explain";

export type EvidenceKind = "Liquidada" | "Recusada" | "Transferida" | "Bloqueada" | "Identidade atualizada";

export interface EvidenceEntry {
  kind: EvidenceKind;
  title: string;
  description: string;
  eventName: string;
  code?: number;
  blockNumber: bigint;
  logIndex: number;
  timestamp: number;
  hash: string;
  from?: string;
  to?: string;
  fund?: string;
  fundSymbol?: string;
  buyerPays?: bigint;
  sellerReceives?: bigint;
  treasuryAmount?: bigint;
  source?: number;
  navTs?: bigint;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function relativeAge(timestamp: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor(now / 1000) - timestamp);
  if (seconds < 60) return "há menos de 1 min";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return `há ${Math.floor(hours / 24)} d`;
}

export function sortEvidence(entries: readonly EvidenceEntry[]): EvidenceEntry[] {
  return [...entries].sort((a, b) =>
    a.blockNumber === b.blockNumber
      ? b.logIndex - a.logIndex
      : a.blockNumber > b.blockNumber ? -1 : 1,
  );
}

export function assembleTimeline(entries: readonly EvidenceEntry[], limit = 100): EvidenceEntry[] {
  return sortEvidence(entries).slice(0, limit);
}

export function evidenceCounts(entries: readonly EvidenceEntry[]) {
  return {
    blocked: entries.filter((entry) => entry.kind === "Bloqueada" || entry.kind === "Recusada").length,
    operations: entries.filter((entry) => entry.kind === "Transferida" || entry.kind === "Liquidada").length,
  };
}

export function evidenceState(entry: Pick<EvidenceEntry, "kind" | "eventName">): "permitido" | "bloqueado" {
  return entry.kind === "Liquidada"
    || entry.kind === "Transferida"
    || entry.eventName === "Approved"
    ? "permitido"
    : "bloqueado";
}

export function transferBlockedText(code: number, data: bigint, from: string, to: string, personaName: (address: string) => string) {
  const reason = explain(code, data);
  return `${personaName(from)} tentou enviar cotas para ${personaName(to)}; o contrato bloqueou. ${reason.mensagem}`;
}

export function withFund(entry: EvidenceEntry, fund: { fund: string; fundSymbol: string }): EvidenceEntry {
  if (entry.kind === "Identidade atualizada") {
    const { fund: _fund, fundSymbol: _symbol, ...global } = entry;
    return global;
  }
  return { ...entry, ...fund };
}

export function filterEvidence(entries: readonly EvidenceEntry[], filter: "todos" | "bloqueios" | "operacoes" | "identidade"): EvidenceEntry[] {
  return entries.filter((entry) => filter === "todos" || (filter === "bloqueios" && (entry.kind === "Bloqueada" || entry.kind === "Recusada")) || (filter === "operacoes" && (entry.kind === "Liquidada" || entry.kind === "Transferida")) || (filter === "identidade" && entry.kind === "Identidade atualizada"));
}

/** O registro de identidades é global: a leitura por fundo traz o mesmo evento várias vezes. */
export function dedupeEvidence(entries: readonly EvidenceEntry[]): EvidenceEntry[] {
  return [...new Map(entries.map((entry) => [`${entry.hash}-${entry.logIndex}`, entry])).values()];
}

const MODULES: Record<string, string> = {
  attestation: "Atestação",
  compliance: "Compliance",
  fallbackOracle: "Oráculo de fallback",
  fundNav: "Contabilidade (FundNav)",
  jurisdiction: "Regra de jurisdição",
  lockup: "Regra de carência",
  maxBalance: "Regra de concentração",
  router: "Roteador de NAV",
  subscription: "Subscrição",
};

/** Módulos de cada fundo no manifesto; tokens e contratos gerais vêm de `HOME_CONTRACTS`. */
export function moduleContracts(manifest: Record<string, unknown>, symbol: (index: number) => string): { name: string; address: string }[] {
  return Object.entries(manifest).flatMap(([key, value]) => {
    const match = /^fund(\d+)_(\w+)$/.exec(key);
    return match && MODULES[match[2]] && typeof value === "string" ? [{ name: `${symbol(Number(match[1]))} · ${MODULES[match[2]]}`, address: value }] : [];
  });
}
