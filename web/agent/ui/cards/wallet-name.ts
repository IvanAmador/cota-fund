import { listGuests } from "@/lib/guests";
import { PERSONAS, personaAddress } from "@/lib/personas";

export function walletName(address: string): string | undefined {
  const same = (other: string) => other.toLowerCase() === address.toLowerCase();
  return PERSONAS.find(item => same(personaAddress(item.id)))?.completo ?? listGuests().find(item => same(item.address))?.name;
}
