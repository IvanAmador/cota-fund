import { describe, expect, it } from "vitest";
import { autoFund, sendControl } from "./transfer-send";

const ok = { raw: "", amount: 1n, balance: 5n, loading: false, failed: false, current: true, blocked: false, busy: false };

describe("controle de envio da transferência", () => {
  it("sem bloqueio: Enviar", () => expect(sendControl(ok)).toEqual({ button: "send", enabled: true, hint: null }));
  it("com bloqueio: Enviar mesmo assim substitui", () => expect(sendControl({ ...ok, blocked: true })).toMatchObject({ button: "force", enabled: true }));
  it("endereço inválido não envia", () => expect(sendControl({ ...ok, raw: "0x123" })).toMatchObject({ enabled: false, hint: "Endereço inválido. Cole os 42 caracteres ou limpe o campo." }));
  it("endereço inválido não libera nem o envio forçado", () => expect(sendControl({ ...ok, raw: "0x123", blocked: true }).enabled).toBe(false));
  it("endereço válido colado envia", () => expect(sendControl({ ...ok, raw: "0x1111111111111111111111111111111111111111" }).enabled).toBe(true));
  it("acima do saldo não envia", () => expect(sendControl({ ...ok, amount: 999n, blocked: true })).toMatchObject({ enabled: false, hint: "Saldo insuficiente: você tem 5 cotas." }));
  it.each([{ loading: true }, { failed: true }, { current: false }, { busy: true }])("desabilitado com %o", (p) => expect(sendControl({ ...ok, ...p }).enabled).toBe(false));
  it.each([{ loading: true }, { failed: true }, { current: false }, { busy: true }])("o envio forçado também fica desabilitado com %o", (p) => expect(sendControl({ ...ok, blocked: true, ...p }).enabled).toBe(false));
  it("quantidade vazia pede a quantidade", () => expect(sendControl({ ...ok, amount: 0n })).toMatchObject({ enabled: false, hint: "Informe a quantidade." }));
});

describe("fundo escolhido automaticamente", () => {
  const base = { pinned: null, manual: false, requested: null, funds: [0, 1, 2], holding: 0 };
  it("o roteiro manda sempre", () => expect(autoFund({ ...base, pinned: 2, manual: true })).toBe(2));
  it("a escolha manual não é sobrescrita", () => expect(autoFund({ ...base, manual: true })).toBeUndefined());
  it("o link da carteira vale na entrada", () => expect(autoFund({ ...base, requested: 1 })).toBe(1));
  it("link para fundo inexistente é ignorado", () => expect(autoFund({ ...base, requested: 9 })).toBe(0));
  it("sem pedido, abre no primeiro fundo com saldo", () => expect(autoFund({ ...base, holding: 2 })).toBe(2));
});
