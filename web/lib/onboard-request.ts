import { getAddress, isAddress, type Address } from "viem";

export interface OnboardRequest {
  address: Address;
  name: string;
  jurisdiction: 1 | 2;
}

export function validateOnboardRequest(body: unknown): OnboardRequest | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["address", "name", "jurisdiction"].includes(key))) return null;
  if (typeof value.address !== "string" || !isAddress(value.address)) return null;
  if (typeof value.name !== "string" || (value.jurisdiction !== 1 && value.jurisdiction !== 2)) return null;
  const name = value.name.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
  if (name.length < 1 || name.length > 32) return null;
  return { address: getAddress(value.address), name, jurisdiction: value.jurisdiction };
}
