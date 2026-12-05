"use client";
import { apresentar } from "@/lib/cambio/apresentacao";
import { useCambio } from "@/lib/cambio/context";
import { formatBrl, formatTaxa } from "@/lib/cambio/convert";
import { formatTusd } from "@/lib/format";
export function Valor({ usd6, tipo, tusd, inline = false, semApoio = false }: { usd6: bigint; tipo: "consulta" | "transacao"; tusd?: string; inline?: boolean; semApoio?: boolean }) {
  const { moeda, taxaE6 } = useCambio();
  const valor = apresentar(usd6, { tipo, moeda, taxaE6, tusd: tusd ?? formatTusd(usd6) });
  return <span><span className="whitespace-nowrap">{valor.principal}</span>{!semApoio && valor.secundario && (inline ? <> <span className="whitespace-nowrap text-xs text-[var(--ink-muted)]">({valor.secundario})</span></> : <span className="block whitespace-nowrap text-xs text-[var(--ink-muted)]">{valor.secundario}</span>)}</span>;
}
export function ApoioReais({ usd6 }: { usd6: bigint }) {
  const { taxaE6 } = useCambio();
  return taxaE6 === null ? null : <span className="whitespace-nowrap text-xs text-[var(--ink-muted)]">{formatBrl(usd6, taxaE6)}</span>;
}
export function OrigemCambio() {
  const { cotacao, taxaE6 } = useCambio();
  if (cotacao.estado === "indisponivel" || taxaE6 === null) return <span>Câmbio indisponível</span>;
  const data = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(cotacao.fonteTs * 1000));
  return <span>Câmbio USD-BRL (compra) {formatTaxa(taxaE6)} · AwesomeAPI · {data}{cotacao.estado === "desatualizado" ? " (desatualizado)" : ""}</span>;
}

export function OrigemConsulta() {
  const { moeda } = useCambio();
  return moeda === "BRL" ? <p className="text-xs text-[var(--ink-muted)]"><OrigemCambio /></p> : null;
}
