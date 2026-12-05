import { isAddress, type Address } from "viem";
import { personaAddress, type PersonaId } from "@/lib/personas";

export type IssuerAction =
  | "createFund"
  | "revoke"
  | "approve"
  | "freeze"
  | "unfreeze"
  | "remove"
  | "attest"
  | "setMaxBps"
  | "setLockup"
  | "setJurisdictionAllowed";

export interface IssuerRequest {
  action: IssuerAction;
  persona?: PersonaId;
  address?: Address;
  jurisdiction?: number;
  valueUsd6?: string;
  validUntil?: number;
  maxBps?: number;
  seconds?: number;
  allowed?: boolean;
  fund?: number;
  symbol?: string;
  name?: string;
  authorizedShares?: string;
  initialNavUsd6?: string;
  basket?: { feed: string; weightBps: number; assetDecimals: number }[];
}

const PERSONAS = ["A", "B", "C", "D", "E"];
const JURISDICTIONS = [1, 2, 9];
const KEYS: Record<IssuerAction, string[]> = {
  createFund: ["action", "symbol", "name", "fallbackSigner", "basket", "maxBps", "authorizedShares", "initialNavUsd6"],
  revoke: ["action", "persona", "address"], approve: ["action", "persona", "address", "jurisdiction"],
  freeze: ["action", "persona", "address"], unfreeze: ["action", "persona", "address"],
  remove: ["action", "address"],
  attest: ["action", "valueUsd6", "validUntil", "fund"],
  setMaxBps: ["action", "maxBps", "fund"], setLockup: ["action", "seconds", "fund"],
  setJurisdictionAllowed: ["action", "jurisdiction", "allowed", "fund"],
};

export function validateIssuerRequest(value: unknown): IssuerRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (typeof body.action !== "string" || !Object.hasOwn(KEYS, body.action)) return null;
  const action = body.action as IssuerAction;
  if (Object.keys(body).some((key) => !KEYS[action].includes(key))) return null;
  if (action === "createFund") {
    if (typeof body.symbol !== "string" || !/^[A-Z0-9]{2,8}$/.test(body.symbol)) return null;
    if (typeof body.name !== "string" || body.name.length < 1 || body.name.length > 40) return null;
    if (typeof body.authorizedShares !== "string" || !/^\d{1,13}$/.test(body.authorizedShares)) return null;
    const shares = BigInt(body.authorizedShares);
    if (shares < 1n || shares > 1_000_000_000_000n) return null;
    if (typeof body.initialNavUsd6 !== "string" || !/^\d{1,25}$/.test(body.initialNavUsd6)) return null;
    const initialNav = BigInt(body.initialNavUsd6);
    if (initialNav < 10_000n || initialNav > 10n ** 24n) return null;
    if (!Array.isArray(body.basket) || body.basket.length < 1 || body.basket.length > 5) return null;
    const feeds = new Set<string>();
    let totalWeight = 0;
    for (const item of body.basket) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const row = item as Record<string, unknown>;
      if (Object.keys(row).some((key) => !["feed", "weightBps", "assetDecimals"].includes(key))) return null;
      if (typeof row.feed !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(row.feed)) return null;
      if (feeds.has(row.feed.toLowerCase())) return null;
      feeds.add(row.feed.toLowerCase());
      if (!Number.isInteger(row.weightBps) || Number(row.weightBps) < 100 || Number(row.weightBps) > 10000) return null;
      totalWeight += Number(row.weightBps);
      if (!Number.isInteger(row.assetDecimals) || Number(row.assetDecimals) < 0 || Number(row.assetDecimals) > 30) return null;
    }
    if (totalWeight > 10000) return null;
    if (body.maxBps !== undefined && (!Number.isInteger(body.maxBps) || Number(body.maxBps) < 100 || Number(body.maxBps) > 10000)) return null;
    return {
      action,
      ...(typeof body.maxBps === "number" ? { maxBps: body.maxBps } : {}),
      symbol: body.symbol,
      name: body.name,
      authorizedShares: body.authorizedShares,
      initialNavUsd6: body.initialNavUsd6,
      basket: body.basket as IssuerRequest["basket"],
    };
  }
  const persona = body.persona;
  const address = body.address;
  if (["revoke", "approve", "freeze", "unfreeze", "remove"].includes(action)) {
    const hasPersona = persona !== undefined;
    const hasAddress = address !== undefined;
    if (hasPersona === hasAddress) return null;
    if (hasPersona && (typeof persona !== "string" || !PERSONAS.includes(persona))) return null;
    if (hasAddress && (typeof address !== "string" || !isAddress(address))) return null;
  }
  if (action === "remove" && PERSONAS.some((id) => personaAddress(id as PersonaId).toLowerCase() === String(address).toLowerCase())) return null;
  if (action === "approve" && !JURISDICTIONS.includes(Number(body.jurisdiction))) return null;
  if (action === "attest") {
    if (typeof body.valueUsd6 !== "string" || !/^\d+$/.test(body.valueUsd6)) return null;
    const valueUsd6 = BigInt(body.valueUsd6);
    if (valueUsd6 < 1_000_000n || valueUsd6 > 1_000_000_000_000_000n) return null;
    const now = Math.floor(Date.now() / 1000);
    const expiry = Number(body.validUntil);
    const tenYears = 10 * 365 * 24 * 60 * 60;
    if (!Number.isSafeInteger(body.validUntil) || expiry <= now || expiry > now + tenYears) return null;
  }
  if (action === "setMaxBps" && (!Number.isInteger(body.maxBps) || Number(body.maxBps) < 1 || Number(body.maxBps) > 10000)) return null;
  if (action === "setLockup" && (!Number.isInteger(body.seconds) || Number(body.seconds) < 60 || Number(body.seconds) > 604800)) return null;
  if (action === "setJurisdictionAllowed" && (!JURISDICTIONS.includes(Number(body.jurisdiction)) || typeof body.allowed !== "boolean")) return null;
  if (["attest", "setMaxBps", "setLockup", "setJurisdictionAllowed"].includes(action)) {
    if (body.fund !== undefined && (!Number.isInteger(body.fund) || Number(body.fund) < 0 || Number(body.fund) >= 100)) return null;
  }
  return {
    action,
    ...(typeof persona === "string" ? { persona: persona as PersonaId } : {}),
    ...(typeof address === "string" ? { address: address as Address } : {}),
    ...(typeof body.jurisdiction === "number" ? { jurisdiction: body.jurisdiction } : {}),
    ...(typeof body.valueUsd6 === "string" ? { valueUsd6: body.valueUsd6 } : {}),
    ...(typeof body.validUntil === "number" ? { validUntil: body.validUntil } : {}),
    ...(typeof body.maxBps === "number" ? { maxBps: body.maxBps } : {}),
    ...(typeof body.seconds === "number" ? { seconds: body.seconds } : {}),
    ...(typeof body.allowed === "boolean" ? { allowed: body.allowed } : {}),
    ...(typeof body.fund === "number" ? { fund: body.fund } : {}),
  };
}

export function allowIssuerRequest(hits: number[], now: number, limit = 20, windowMs = 60_000): { allowed: boolean; hits: number[] } {
  const active = hits.filter((time) => now - time < windowMs);
  if (active.length >= limit) return { allowed: false, hits: active };
  return { allowed: true, hits: [...active, now] };
}
