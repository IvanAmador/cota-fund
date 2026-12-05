import { PERSONAS, personaAddress } from "@/lib/personas";

/** Pessoas fictícias da demo: permite citar um destinatário pelo nome, sem pedir o endereço. */
export function personaDirectory(): { nome: string; endereco: string }[] {
  return PERSONAS.map((item) => ({ nome: item.completo, endereco: personaAddress(item.id) }));
}

export function personaIdentity(address: string | undefined): { nome: string; papel: string } | null {
  if (address === undefined) return null;
  const normalized = address.toLowerCase();
  const persona = PERSONAS.find((item) => personaAddress(item.id).toLowerCase() === normalized);
  return persona ? { nome: persona.completo, papel: persona.situacao } : { nome: "Convidado", papel: "investidor convidado" };
}
