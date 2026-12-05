import { describe, expect, it } from "vitest";
import {
  allocationPreview,
  canCreateFund,
  parseShares,
  percentToBps,
  toCreateFundPayload,
  usdToUsd6,
  validateCreateFund,
  type CreateFundForm,
} from "./create-fund";

const valid: CreateFundForm = {
  symbol: "NOVA1",
  name: "Fundo novo",
  authorizedShares: "1000",
  initialNavUsd: "10",
  maxBps: 1000,
  assets: [
    { feed: "0x2222222222222222222222222222222222222222", weightPercent: "25", assetDecimals: 8 },
    { feed: "0x3333333333333333333333333333333333333333", weightPercent: "25", assetDecimals: 18 },
  ],
};

describe("validação de criação de fundo", () => {
  it("aceita cotas, valor inicial, percentuais e limite válidos", () => {
    expect(canCreateFund(valid)).toBe(true);
    expect(validateCreateFund(valid)).toEqual([]);
  });

  it("aceita soma exatamente 100% (caixa-alvo zero) e recusa acima", () => {
    const full = { ...valid, assets: [{ ...valid.assets[0], weightPercent: "60" }, { ...valid.assets[1], weightPercent: "40" }] };
    expect(validateCreateFund(full)).toEqual([]);
    const over = { ...valid, assets: [{ ...valid.assets[0], weightPercent: "60" }, { ...valid.assets[1], weightPercent: "40,01" }] };
    expect(validateCreateFund(over)).toContain("A soma dos percentuais não pode passar de 100%; o que sobra fica em caixa.");
  });

  it("exige pelo menos 1% por ativo e percentuais bem formados", () => {
    const small = { ...valid, assets: [{ ...valid.assets[0], weightPercent: "0,99" }] };
    expect(validateCreateFund(small)).toContain("Cada ativo precisa de pelo menos 1% do fundo.");
    expect(validateCreateFund({ ...valid, assets: [{ ...valid.assets[0], weightPercent: "1" }] })).toEqual([]);
    const bad = { ...valid, assets: [{ ...valid.assets[0], weightPercent: "abc" }] };
    expect(validateCreateFund(bad)).toContain("Cada percentual deve ser um número com até 2 casas decimais.");
    expect(percentToBps("12,5")).toBe(1250);
    expect(percentToBps("12,555")).toBeNull();
  });

  it("valida cotas autorizadas, valor inicial e limite de concentração", () => {
    expect(validateCreateFund({ ...valid, authorizedShares: "0" })).toContain("Informe as cotas autorizadas: um inteiro de 1 a 1.000.000.000.000.");
    expect(validateCreateFund({ ...valid, authorizedShares: "1,5" })[0]).toContain("cotas autorizadas");
    expect(validateCreateFund({ ...valid, initialNavUsd: "0,0000001" })).toContain("Informe o valor inicial da cota em tUSD, com até 6 casas.");
    expect(validateCreateFund({ ...valid, initialNavUsd: "0,005" })).toContain("O valor inicial da cota deve ser de pelo menos US$ 0,01.");
    expect(validateCreateFund({ ...valid, initialNavUsd: "0,01" })).toEqual([]);
    expect(validateCreateFund({ ...valid, maxBps: 99 })).toContain("O limite de concentração deve ficar entre 1% e 100% das cotas autorizadas.");
    expect(validateCreateFund({ ...valid, maxBps: 10_000 })).toEqual([]);
    expect(validateCreateFund({ ...valid, maxBps: 10_001 })).toHaveLength(1);
  });

  it("explica campos vazios e repetição (o signer do fallback vem do servidor)", () => {
    const errors = validateCreateFund({
      ...valid,
      symbol: "",
      name: "",
      assets: [
        { feed: "0x2222222222222222222222222222222222222222", weightPercent: "10" },
        { feed: "0x2222222222222222222222222222222222222222", weightPercent: "10" },
      ],
    });
    expect(errors).toContain("Informe o símbolo.");
    expect(errors).toContain("Informe o nome.");
    expect(errors).toContain("Cada ativo pode aparecer uma única vez.");
  });

  it("aplica os limites de tamanho", () => {
    expect(validateCreateFund({ ...valid, symbol: "too-long-symbol" })).toContain("Use de 2 a 8 caracteres A–Z ou 0–9 no símbolo.");
    expect(validateCreateFund({ ...valid, name: "x".repeat(41) })).toContain("O nome pode ter até 40 caracteres.");
    const six = Array.from({ length: 6 }, (_, index) => ({ feed: `feed-${index}`, weightPercent: "5" }));
    expect(validateCreateFund({ ...valid, assets: six })).toContain("O fundo aceita no máximo 5 ativos.");
    expect(validateCreateFund({ ...valid, assets: [] })).toContain("Adicione ao menos um ativo ao fundo.");
    expect(validateCreateFund({ ...valid, assets: [{ feed: "", weightPercent: "" }] })).toEqual(["Adicione ao menos um ativo ao fundo."]);
  });
});

describe("conversões e prévia da alocação", () => {
  it("converte tUSD e cotas, recusando casas demais", () => {
    expect(usdToUsd6("20")).toBe(20_000_000n);
    expect(usdToUsd6("20,5")).toBe(20_500_000n);
    expect(usdToUsd6("0,0000001")).toBeNull();
    expect(parseShares("1000")).toBe(1000n);
    expect(parseShares("0")).toBeNull();
    expect(parseShares("1000000000001")).toBeNull();
  });

  it("calcula PL de lançamento, caixa-alvo e exposição por ativo", () => {
    const preview = allocationPreview(valid);
    expect(preview.initialPlUsd6).toBe(10_000_000_000n);
    expect(preview.totalWeightBps).toBe(5000);
    expect(preview.cashWeightBps).toBe(5000);
    expect(preview.exposureUsd6).toEqual([2_500_000_000n, 2_500_000_000n]);
  });

  it("devolve nulos quando os campos não permitem calcular", () => {
    const preview = allocationPreview({ ...valid, authorizedShares: "x", assets: [{ feed: "f", weightPercent: "70" }, { feed: "g", weightPercent: "40" }] });
    expect(preview.initialPlUsd6).toBeNull();
    expect(preview.cashWeightBps).toBeNull();
    expect(preview.exposureUsd6).toEqual([null, null]);
  });

  it("monta o payload do emissor com inteiros em string", () => {
    expect(toCreateFundPayload(valid)).toEqual({
      action: "createFund",
      symbol: "NOVA1",
      name: "Fundo novo",
      maxBps: 1000,
      authorizedShares: "1000",
      initialNavUsd6: "10000000",
      basket: [
        { feed: "0x2222222222222222222222222222222222222222", weightBps: 2500, assetDecimals: 8 },
        { feed: "0x3333333333333333333333333333333333333333", weightBps: 2500, assetDecimals: 18 },
      ],
    });
  });
});
