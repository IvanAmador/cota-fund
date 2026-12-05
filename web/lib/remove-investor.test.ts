import { beforeEach, describe, expect, it } from "vitest";
import { createGuest, guestKey, listGuests } from "./guests";
import { removalConfirmText, removeInvestor } from "./remove-investor";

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

const BASE = "Excluir Maria? O cadastro é encerrado no contrato: o endereço deixa de poder enviar ou receber cotas e não pode se cadastrar de novo por esta tela. O histórico continua público na blockchain.";

describe("exclusão de investidor", () => {
  beforeEach(installLocalStorage);

  it("avisa que não há volta e quantas cotas ficam paradas", () => {
    expect(removalConfirmText("Maria", 0n)).toBe(BASE);
    expect(removalConfirmText("Maria", 1n)).toBe(`${BASE} 1 cota fica parada na carteira.`);
    expect(removalConfirmText("Maria", 5n)).toBe(`${BASE} 5 cotas ficam paradas na carteira.`);
  });

  it("mantém registro e chave quando a transação reverte ou o envio falha", async () => {
    const { record } = createGuest("Maria", 1);
    await expect(removeInvestor(record.address, { send: async () => "0x01", wait: async () => "reverted", jurisdictionOf: async () => 1 })).rejects.toThrow("Transação revertida.");
    await expect(removeInvestor(record.address, { send: async () => { throw new Error("recusado"); }, wait: async () => "success", jurisdictionOf: async () => 1 })).rejects.toThrow("recusado");
    expect(listGuests()).toHaveLength(1);
    expect(guestKey(record.address)).not.toBeNull();
  });

  it("remove o registro quando outra aba já excluiu o investidor", async () => {
    const { record } = createGuest("Maria", 1);
    await expect(removeInvestor(record.address, { send: async () => "0x01", wait: async () => "reverted", jurisdictionOf: async () => 0 })).rejects.toThrow("Este investidor não está cadastrado.");
    expect(listGuests()).toEqual([]);
    expect(guestKey(record.address)).toBeNull();
  });

  it("mantém registro e chave quando a leitura da jurisdição falha", async () => {
    const { record } = createGuest("Maria", 1);
    await expect(removeInvestor(record.address, { send: async () => "0x01", wait: async () => "reverted", jurisdictionOf: async () => { throw new Error("falha"); } })).rejects.toThrow("Transação revertida.");
    expect(listGuests()).toHaveLength(1);
    expect(guestKey(record.address)).not.toBeNull();
  });

  it("apaga o registro local só depois da confirmação", async () => {
    const { record } = createGuest("Maria", 1);
    const hash = await removeInvestor(record.address, {
      send: async () => "0x01",
      jurisdictionOf: async () => 1,
      wait: async () => { expect(listGuests()).toHaveLength(1); return "success"; },
    });
    expect(hash).toBe("0x01");
    expect(listGuests()).toEqual([]);
  });
});
