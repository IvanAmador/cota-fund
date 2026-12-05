import { beforeEach, describe, expect, it } from "vitest";
import { createGuest, guestId, guestKey, listGuests, removeGuest } from "./guests";
import { personaAccount, personaAddress } from "./personas";

function installLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, String(value)); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => store.clear(),
    },
  });
}

describe("guests", () => {
  beforeEach(installLocalStorage);

  it("grava o registro e a chave local e lista o convidado", () => {
    const { record, privateKey } = createGuest("Lia", 2);
    expect(record).toMatchObject({ name: "Lia", jurisdiction: 2, address: expect.stringMatching(/^0x[0-9a-fA-F]{40}$/) });
    expect(record.createdAt).toBeTypeOf("number");
    expect(guestKey(record.address)).toBe(privateKey);
    expect(listGuests()).toEqual([record]);
    expect(guestId(record.address)).toBe(`guest-${record.address}`);
  });

  it("usa a conta local de convidado para assinar", () => {
    const { record } = createGuest("Lia", 1);
    const id = guestId(record.address);
    expect(personaAddress(id)).toBe(record.address);
    expect(personaAccount(id).address).toBe(record.address);
  });

  it("remove o registro e a chave local do convidado", () => {
    const { record } = createGuest("Lia", 1);
    removeGuest(record.address);
    expect(listGuests()).toEqual([]);
    expect(guestKey(record.address)).toBeNull();
  });

  it("falha claramente quando a chave do convidado não existe", () => {
    expect(() => personaAccount(guestId("0x0000000000000000000000000000000000000001"))).toThrow(/chave/i);
  });
});
