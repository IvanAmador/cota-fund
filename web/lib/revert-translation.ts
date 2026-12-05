import { decodeErrorResult, type Abi } from "viem";
import { revertData } from "@/lib/revert-data";
import { decodeTransferRestricted } from "@/lib/decode";
import { explain } from "@/lib/explain";

const MENSAGENS: Record<string, string> = {
  NotRegistered: "Este investidor não está cadastrado.",
  AccountFrozen: "Investidor congelado não pode ser excluído.",
  InvalidJurisdiction: "Jurisdição inválida.",
  ExpiryNotFuture: "A validade da atestação precisa estar no futuro.",
  MaxBpsTooHigh: "O limite de concentração não pode passar de 100%.",
  InvalidParams: "O contrato rejeitou esses parâmetros.",
  InvalidBasket: "O fundo precisa ter de 1 a 5 ativos de feeds permitidos, sem repetição, com pelo menos 1% cada e soma de até 100%.",
  InvalidAssets: "O fundo precisa ter de 1 a 5 ativos, com pelo menos 1% cada e soma de até 100%.",
  DuplicateFeed: "Cada feed pode aparecer uma única vez.",
  FeedNotFresh: "Um dos feeds está desatualizado ou inválido agora: o fundo só nasce com preço fresco do Chainlink. No Anvil, renove os feeds simulados e tente de novo.",
  PricingNotSet: "A factory ainda não tem o contrato de preço (FundPricingFactory) configurado.",
  NotSubscription: "Só o contrato de subscrição do fundo pode aplicar um pagamento.",
  FeedNotAllowed: "Um dos feeds não está permitido pela factory.",
  OwnableUnauthorizedAccount: "A conta configurada no servidor não é dona deste contrato.",
  Expired: "A operação expirou antes de ser confirmada.",
  WrongSigner: "A assinatura não corresponde ao signer configurado neste fundo.",
  StaleNonce: "O relatório foi recusado porque o nonce já foi usado. Leia o nonce atual e tente novamente.",
  FutureTimestamp: "O horário do relatório está no futuro.",
  ReportExpired: "O relatório fallback expirou antes da confirmação.",
  ValidityTooLong: "A validade do relatório excede o maxAge configurado no oráculo.",
  ZeroNav: "O oráculo não aceita NAV igual a zero.",
  PriceAboveLimit: "O NAV subiu depois da cotação e o preço passou do máximo que você aceitou. Nada foi cobrado; confira o novo valor e tente de novo.",
  DeadlineExpired: "O prazo da subscrição venceu antes da confirmação. Tente de novo.",
  NonceJumpTooLarge: "O nonce ultrapassa o salto máximo aceito pelo contrato.",
};

function formatDuration(seconds: bigint): string {
  if (seconds <= 0n) return "alguns instantes";
  if (seconds % 3_600n === 0n) return `${seconds / 3_600n} ${seconds === 3_600n ? "hora" : "horas"}`;
  if (seconds >= 60n) {
    const minutes = (seconds + 59n) / 60n;
    return `${minutes} ${minutes === 1n ? "minuto" : "minutos"}`;
  }
  return `${seconds} ${seconds === 1n ? "segundo" : "segundos"}`;
}

export function translateContractError(error: unknown, abis: readonly Abi[]): string {
  const data = revertData(error);
  if (!data) return error instanceof Error ? error.message : "Falha de rede ou transação recusada. Tente novamente.";
  const restricted = decodeTransferRestricted(data);
  if (restricted) {
    const explanation = explain(restricted.code, restricted.data);
    return `${explanation.mensagem} ${explanation.acao}`;
  }
  for (const abi of abis) {
    try {
      const decoded = decodeErrorResult({ abi, data });
      if (decoded.errorName === "FaucetLimit") {
        return `O limite de depósito (US$ 10.000,00 por hora) foi atingido. Tente novamente em ${formatDuration(BigInt((decoded.args?.[0] ?? 0) as bigint | number))}.`;
      }
      if (decoded.errorName === "ERC20InsufficientBalance") {
        return "Saldo de tUSD insuficiente para esta operação.";
      }
      return MENSAGENS[decoded.errorName] ?? `O contrato recusou a operação (${decoded.errorName}).`;
    } catch {
      // Outro ABI pode conter o seletor do contrato que originou o revert.
    }
  }
  return "O contrato recusou a operação. Consulte os detalhes da transação.";
}
