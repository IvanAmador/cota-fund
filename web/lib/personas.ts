import { encodePacked, keccak256, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { guestKey, listGuests } from "./guests";

export type SeedPersonaId = "A" | "B" | "C" | "D" | "E";
export type GuestPersonaId = `guest-${Address}`;
export type PersonaId = SeedPersonaId | GuestPersonaId;

export interface Persona {
  id: PersonaId;
  /** Nome ficticio, so da interface; nada disso vai para a cadeia. */
  nome: string;
  /** Nome completo, como nas telas de referencia. */
  completo: string;
  avatar: string;
  /** Situacao em uma linha, igual ao Seed. */
  situacao: string;
  /** O que a persona demonstra. */
  testa: string;
}

export const PERSONAS: readonly Persona[] = [
  { id: "A", nome: "Helena", completo: "Helena Duarte", avatar: "/avatars/helena.svg", situacao: "Aprovada, cotas liberadas", testa: "Transferência válida" },
  { id: "B", nome: "Rafael", completo: "Rafael Moreira", avatar: "/avatars/rafael.svg", situacao: "Aprovado; cotas recebidas ficam 3 min em carência", testa: "Bloqueio por carência logo após receber cotas" },
  { id: "C", nome: "Beatriz", completo: "Beatriz Santana", avatar: "/avatars/beatriz.svg", situacao: "Aprovação revogada", testa: "Bloqueio de carteira não aprovada" },
  { id: "D", nome: "Carlos", completo: "Carlos Whitfield", avatar: "/avatars/carlos.svg", situacao: "Jurisdição não permitida", testa: "Bloqueio por jurisdição" },
  { id: "E", nome: "Inês", completo: "Inês Carvalho", avatar: "/avatars/ines.svg", situacao: "Perto do limite de concentração", testa: "Bloqueio por concentração" },
];

export const EMISSOR = { nome: "Tomás", avatar: "/avatars/tomas.svg" } as const;

/**
 * Mesma derivacao de `personaKey` em contracts/script/Seed.s.sol.
 * Chave publica de demo, sem valor: so existe na testnet.
 */
export function personaKey(id: SeedPersonaId): Hex {
  return keccak256(encodePacked(["string"], [`hackglina-persona-${id}`]));
}

export function personaAccount(id: PersonaId) {
  if (isGuestId(id)) {
    const key = guestKey(id.slice("guest-".length) as Address);
    if (!key) throw new Error(`Chave local do convidado ${id.slice("guest-".length)} não encontrada.`);
    return privateKeyToAccount(key);
  }
  return privateKeyToAccount(personaKey(id));
}

export function personaAddress(id: PersonaId): Hex {
  if (isGuestId(id)) return id.slice("guest-".length) as Address;
  return personaAccount(id).address;
}

export function isGuestId(id: PersonaId): id is GuestPersonaId {
  return id.startsWith("guest-") && /^guest-0x[0-9a-fA-F]{40}$/.test(id);
}

export function getPersona(id: PersonaId): Persona | undefined {
  if (!isGuestId(id)) return PERSONAS.find((persona) => persona.id === id);
  const address = id.slice("guest-".length).toLowerCase();
  const guest = listGuests().find((item) => item.address.toLowerCase() === address);
  if (!guest) return undefined;
  return {
    id,
    nome: guest.name,
    completo: guest.name,
    avatar: "/avatars/guest.svg",
    situacao: "Investidor convidado",
    testa: "Investidor novo",
  };
}

export function demoOracleAddress(): Hex {
  const key = keccak256(encodePacked(["string"], ["hackglina-persona-oracle"]));
  return privateKeyToAccount(key).address;
}
