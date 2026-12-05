import type { Address, Hex } from "viem";
import { cotas } from "./format";
import { explain } from "./explain";

export type FeedName = "Transfer" | "TransferBlocked" | "Settled" | "SettlementRefused" | "OrderCreated" | "OrderCancelled" | "Subscribed" | "Approved" | "Revoked" | "Removed";
export interface FeedEvent { name: FeedName; address: Address; args: Record<string, unknown>; blockNumber: bigint; logIndex: number; hash: Hex }
export type FeedKind = "Bloqueada" | "Recusada" | "Subscrição" | "Liquidada" | "Oferta" | "Identidade" | "Transferida";
export interface FeedRow { hash: Hex; blockNumber: bigint; logIndex: number; kind: FeedKind; tone: "permitido" | "bloqueado" | "neutro"; refusal: boolean; text: string; timestamp: number | null }
export interface FeedContext { symbolOf(address: string): string | null; nameOf(address: string): string }
export interface FeedResult { rows: FeedRow[]; refusal: FeedRow | null; done: boolean; failed: boolean }
export interface FeedDeps { fetchPage(from: bigint, to: bigint): Promise<FeedEvent[]>; blockTime(block: bigint): Promise<number> }

/** Linhas de atividade na home; a última recusa aparece à parte, abaixo delas. */
const MAX_ROWS = 3;

export function blockPages(latest: bigint, floor: bigint, size = 49_000n, max = 10): { from: bigint; to: bigint }[] {
  const pages: { from: bigint; to: bigint }[] = [];
  if (size <= 0n) return pages;
  for (let to = latest; to >= floor && pages.length < max;) {
    const from = to - size + 1n > floor ? to - size + 1n : floor;
    pages.push({ from, to }); to = from - 1n;
  }
  return pages;
}
const priority: Record<FeedName, number> = { TransferBlocked: 0, SettlementRefused: 0, Subscribed: 1, Settled: 1, OrderCreated: 2, OrderCancelled: 2, Approved: 3, Revoked: 3, Removed: 3, Transfer: 4 };
const newest = (a: FeedEvent, b: FeedEvent) => a.blockNumber === b.blockNumber ? b.logIndex - a.logIndex : a.blockNumber > b.blockNumber ? -1 : 1;
export function toRows(events: readonly FeedEvent[], context: FeedContext): FeedRow[] {
  const grouped = new Map<string, FeedEvent>();
  for (const event of [...events].sort(newest)) {
    const key = event.hash.toLowerCase(); const previous = grouped.get(key);
    if (!previous || priority[event.name] < priority[previous.name]) grouped.set(key, event);
  }
  return [...grouped.values()].sort(newest).map(event => {
    const a = event.args; const name = (key: string) => context.nameOf(String(a[key]));
    const fund = event.name === "Transfer" || event.name === "TransferBlocked" || event.name === "Subscribed" ? event.address : String(a.fund);
    const symbol = context.symbolOf(fund) ?? context.nameOf(fund);
    const qty = cotas((a.qty ?? a.value ?? 0n) as bigint);
    const reason = () => explain(Number(a.code), (a.data ?? 0n) as bigint).mensagem;
    let kind: FeedKind; let text: string;
    switch (event.name) {
      case "Settled": kind = "Liquidada"; text = `${name("seller")} vendeu ${qty} do ${symbol} para ${name("buyer")}.`; break;
      case "Subscribed": kind = "Subscrição"; text = `${name("buyer")} subscreveu ${qty} do ${symbol}.`; break;
      case "TransferBlocked": kind = "Bloqueada"; text = `${name("from")} tentou enviar cotas para ${name("to")}; o contrato bloqueou. ${reason()}`; break;
      case "SettlementRefused": kind = "Recusada"; text = `O aceite da oferta #${a.id} foi recusado. ${reason()}`; break;
      case "OrderCreated": kind = "Oferta"; text = Number(a.side) === 0 ? `${name("maker")} colocou ${qty} do ${symbol} à venda.` : `${name("maker")} fez uma oferta de compra de ${qty} do ${symbol}.`; break;
      case "OrderCancelled": kind = "Oferta"; text = `A oferta #${a.id} do ${symbol} foi cancelada.`; break;
      case "Approved": kind = "Identidade"; text = `${name("who")} recebeu aprovação.`; break;
      case "Revoked": kind = "Identidade"; text = `O emissor revogou a aprovação de ${name("who")}.`; break;
      case "Removed": kind = "Identidade"; text = `O cadastro de ${name("who")} foi excluído.`; break;
      case "Transfer": kind = "Transferida"; text = String(a.from).toLowerCase() === "0x0000000000000000000000000000000000000000" ? `${qty} do ${symbol} ${a.value === 1n ? "emitida" : "emitidas"} para ${name("to")}.` : `${qty} do ${symbol} ${a.value === 1n ? "passou" : "passaram"} de ${name("from")} para ${name("to")}.`; break;
    }
    const refusal = event.name === "TransferBlocked" || event.name === "SettlementRefused";
    const tone = refusal ? "bloqueado" : event.name === "OrderCreated" || event.name === "OrderCancelled" || event.name === "Revoked" || event.name === "Removed" ? "neutro" : "permitido";
    return { hash: event.hash, blockNumber: event.blockNumber, logIndex: event.logIndex, kind, tone, refusal, text, timestamp: null };
  });
}
export async function searchFeed({ deps, context, latest, floor, onUpdate, cancelled }: { deps: FeedDeps; context: FeedContext; latest: bigint; floor: bigint; onUpdate(result: FeedResult): void; cancelled(): boolean }): Promise<FeedResult> {
  const events: FeedEvent[] = []; const times = new Map<bigint, number | null>();
  let result: FeedResult = { rows: [], refusal: null, done: false, failed: false };
  let previous = "";
  for (const page of blockPages(latest, floor)) {
    if (cancelled()) return result;
    try { events.push(...await deps.fetchPage(page.from, page.to)); } catch { result = { ...result, failed: true }; break; }
    if (cancelled()) return result;
    const all = toRows(events, context); const rows = all.filter(row => !row.refusal).slice(0, MAX_ROWS);
    const refusal = all.find(row => row.refusal) ?? null;
    const visible = refusal ? [...rows, refusal] : rows;
    const blocks = [...new Set(visible.map(row => row.blockNumber))].filter(block => !times.has(block));
    const settled = await Promise.allSettled(blocks.map(block => deps.blockTime(block)));
    blocks.forEach((block, i) => times.set(block, settled[i].status === "fulfilled" ? (settled[i] as PromiseFulfilledResult<number>).value : null));
    if (cancelled()) return result;
    const withTime = (row: FeedRow): FeedRow => ({ ...row, timestamp: times.get(row.blockNumber) ?? null });
    result = { rows: rows.map(withTime), refusal: refusal ? withTime(refusal) : null, done: false, failed: false };
    const signature = JSON.stringify(result, (_, value) => typeof value === "bigint" ? value.toString() : value);
    if (signature !== previous) { onUpdate(result); previous = signature; }
    if (rows.length >= MAX_ROWS && refusal) break;
  }
  result = { ...result, done: true };
  if (!cancelled()) onUpdate(result);
  return result;
}
