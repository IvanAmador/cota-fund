import { describe, expect, it } from "vitest";
import { validateTransferIntent } from "./intent";

const from = "0x0000000000000000000000000000000000000001" as const;
const to = "0x0000000000000000000000000000000000000002";
const ctx = { from, fundCount: 1, released: 5n, chainId: 1 };
describe("intenção de transferência", () => {
  it.each(["0", "-1", "1.5", "1e3", "", "1000000000000000000000", "6"])("recusa quantidade %s", quantity => expect(validateTransferIntent({ fundIndex: 0, to, quantity, balance: "100" }, ctx).ok).toBe(false));
  it.each([{ to: "" }, { to: from }, { to: "0x52908400098527886E0F7030069857D2E4169Ee7" }, { fundIndex: 1 }])("recusa dados inválidos", changes => expect(validateTransferIntent({ fundIndex: 0, to, quantity: "1", ...changes }, ctx).ok).toBe(false));
  it("retorna quantidade bigint", () => expect(validateTransferIntent({ fundIndex: 0, to, quantity: "1" }, ctx)).toMatchObject({ ok: true, intent: { from, quantity: 1n } }));
  it("recusa endereço zero e espaços", () => {
    expect(validateTransferIntent({ fundIndex: 0, to: "0x0000000000000000000000000000000000000000", quantity: "1" }, ctx)).toEqual({ ok: false, reason: "Endereço de destino inválido." });
    expect(validateTransferIntent({ fundIndex: 0, to: ` ${to} `, quantity: "1" }, ctx).ok).toBe(false);
  });
  it("aceita endereço maiúsculo válido e 18 dígitos, mas recusa a mesma conta em caixa diferente", () => {
    const upper = "0x52908400098527886E0F7030069857D2E4169EE7";
    expect(validateTransferIntent({ fundIndex: 0, to: upper, quantity: "999999999999999999" }, { ...ctx, released: 999999999999999999n }).ok).toBe(true);
    expect(validateTransferIntent({ fundIndex: 0, to: upper, quantity: "1" }, { ...ctx, from: "0x52908400098527886e0f7030069857d2e4169ee7" }).ok).toBe(false);
  });
});
