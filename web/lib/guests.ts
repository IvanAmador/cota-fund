import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Address, Hex } from "viem";

export type GuestRecord = { address: Address; name: string; jurisdiction: 1 | 2; createdAt: number };

const GUESTS_KEY = "d9-guests";
const guestPrivateKeyStorageKey = (address: Address) => `d9-guest-key:${address}`;

export function createGuest(name: string, jurisdiction: 1 | 2): { record: GuestRecord; privateKey: Hex } {
  const privateKey = generatePrivateKey();
  const address = privateKeyToAccount(privateKey).address;
  const record: GuestRecord = { address, name, jurisdiction, createdAt: Date.now() };
  const guests = listGuests();
  localStorage.setItem(GUESTS_KEY, JSON.stringify([...guests, record]));
  localStorage.setItem(guestPrivateKeyStorageKey(address), privateKey);
  return { record, privateKey };
}

export function listGuests(): GuestRecord[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(GUESTS_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is GuestRecord =>
      item !== null && typeof item === "object" &&
      typeof item.address === "string" && /^0x[0-9a-fA-F]{40}$/.test(item.address) &&
      typeof item.name === "string" && (item.jurisdiction === 1 || item.jurisdiction === 2) &&
      typeof item.createdAt === "number",
    );
  } catch {
    return [];
  }
}

export function removeGuest(address: Address): void {
  const normalized = address.toLowerCase();
  localStorage.setItem(GUESTS_KEY, JSON.stringify(listGuests().filter((guest) => guest.address.toLowerCase() !== normalized)));
  localStorage.removeItem(guestPrivateKeyStorageKey(address));
}

export function guestKey(address: Address): Hex | null {
  const key = localStorage.getItem(guestPrivateKeyStorageKey(address));
  return key && /^0x[0-9a-fA-F]{64}$/.test(key) ? key as Hex : null;
}

export function exportGuestKey(address: Address): Hex {
  const key = guestKey(address);
  if (!key) throw new Error(`Chave local do convidado ${address} não encontrada.`);
  return key;
}

export function guestId(address: Address): `guest-${Address}` {
  return `guest-${address}`;
}
