import { describe, expect, it } from "vitest";
import { parseAbi, toFunctionSelector } from "viem";
import { translateContractError } from "./revert-translation";
import { encodeTransferRestricted } from "./decode";

describe("tradução dos erros de contrato", () => {
  it("decodifica o erro usando o ABI informado", () => {
    const abi = parseAbi(["error FaucetLimit(uint256 availableAfter)"]);
    const selector = toFunctionSelector("FaucetLimit(uint256)");
    const error = { raw: `${selector}${"0".repeat(63)}1` };
    expect(translateContractError(error, [abi])).toContain("O limite de depósito");
    expect(translateContractError(error, [abi])).toContain("US$ 10.000,00");
  });
  it("preserva a mensagem de falha de leitura quando não há revertData", () => {
    expect(translateContractError(new Error("Falha de leitura"), [])).toBe("Falha de leitura");
  });
  it("traduz TransferRestricted pelos códigos públicos", () => {
    expect(translateContractError({ raw: encodeTransferRestricted(19, 0n) }, [])).toContain("fallback assinado");
  });
});

describe("erros do modelo de contabilidade de fundo", () => {
  it("traduz FeedNotFresh e InvalidAssets", () => {
    const abi = parseAbi(["error FeedNotFresh(address feed)", "error InvalidAssets()"]);
    const feedSelector = toFunctionSelector("FeedNotFresh(address)");
    expect(translateContractError({ raw: `${feedSelector}${"0".repeat(64)}` }, [abi])).toContain("preço fresco");
    const assetsSelector = toFunctionSelector("InvalidAssets()");
    expect(translateContractError({ raw: assetsSelector }, [abi])).toContain("pelo menos 1%");
  });
});

describe("erros da exclusão de investidor", () => {
  it("traduz NotRegistered, AccountFrozen e InvalidJurisdiction", () => {
    const abi = parseAbi(["error NotRegistered()", "error AccountFrozen()", "error InvalidJurisdiction()"]);
    const translate = (name: string) => translateContractError({ raw: toFunctionSelector(`${name}()`) }, [abi]);
    expect(translate("NotRegistered")).toBe("Este investidor não está cadastrado.");
    expect(translate("AccountFrozen")).toBe("Investidor congelado não pode ser excluído.");
    expect(translate("InvalidJurisdiction")).toBe("Jurisdição inválida.");
  });
});

describe("saldo de tUSD", () => {
  it("não fala em saque quando falta saldo", () => {
    const abi = parseAbi(["error ERC20InsufficientBalance(address sender,uint256 balance,uint256 needed)"]);
    const selector = toFunctionSelector("ERC20InsufficientBalance(address,uint256,uint256)");
    expect(translateContractError({ raw: `${selector}${"0".repeat(192)}` }, [abi])).toBe("Saldo de tUSD insuficiente para esta operação.");
  });
});
