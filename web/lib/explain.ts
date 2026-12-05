/** Traduz codigos de contracts/src/Codes.sol em mensagem: o que aconteceu, o dado concreto, o que fazer. */

import { cotas, formatTusd } from "./format";

export const CODES = {
  OK: 0,
  SENDER_NOT_APPROVED: 1,
  RECIPIENT_NOT_APPROVED: 2,
  JURISDICTION_NOT_ALLOWED: 3,
  GRACE_PERIOD: 4,
  CONCENTRATION_LIMIT: 5,
  FROZEN: 6,
  PAUSED: 7,
  PRICE_OUT_OF_BAND: 8,
  ORACLE_STALE: 9,
  ATTESTATION_EXPIRED: 10,
  OVER_COLLATERAL: 11,
  OFFER_NOT_OPEN: 12,
  OFFER_EXPIRED: 13,
  INSUFFICIENT_SHARES: 14,
  SHARES_ALLOWANCE: 15,
  INSUFFICIENT_FUNDS: 16,
  FUNDS_ALLOWANCE: 17,
  QUOTE_CHANGED: 18,
  ORACLE_FALLBACK: 19,
  CAPACITY_EXCEEDED: 20,
} as const;

export type CodeName = keyof typeof CODES;

export interface Explanation {
  code: number;
  name: CodeName | "UNKNOWN";
  /** Estado semantico para o SeloEstado. */
  estado: "bloqueado" | "pendente" | "desatualizado";
  /** O que aconteceu, com o dado concreto. */
  mensagem: string;
  /** O que fazer. */
  acao: string;
}

const NOMES = Object.fromEntries(Object.entries(CODES).map(([k, v]) => [v, k])) as Record<number, CodeName>;

/** Formata segundos como "2 min 41 s". */
export function duracao(segundos: bigint | number): string {
  let s = Number(segundos);
  if (s < 60) return `${s} s`;
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min ${s} s`;
}

const num = (v: bigint | number) => Number(v).toLocaleString("pt-BR");

/** O `data` de endereco chega como uint256; mostra 0x1234…abcd. */
const curto = (v: bigint | number) => {
  const h = "0x" + BigInt(v).toString(16).padStart(40, "0");
  return `${h.slice(0, 6)}…${h.slice(-4)}`;
};

/** Entre parênteses; o contrato manda 0 quando não informa a conta (caso do compliance). */
const conta = (v: bigint | number) => (BigInt(v) === 0n ? "" : ` (${curto(v)})`);

const JURISDICAO: Record<number, string> = { 1: "BR", 2: "PT", 9: "US" };
export const jurisdicao = (v: bigint | number) => (Number(v) === 0 ? "—" : JURISDICAO[Number(v)] ?? `código ${Number(v)}`);

export const jurisdicaoNome = (v: bigint | number) => Number(v) === 0 ? "—" : ({ 1: "Brasil", 2: "Portugal", 9: "Estados Unidos" } as Record<number, string>)[Number(v)] ?? `código ${Number(v)}`;

export function explain(code: number, data: bigint | number = 0n, ctx?: { bandBps?: bigint }): Explanation {
  const name = NOMES[code] ?? "UNKNOWN";
  const base = { code, name, estado: "bloqueado" as const };
  switch (code) {
    case CODES.SENDER_NOT_APPROVED:
      return { ...base, mensagem: `O remetente${conta(data)} não está aprovado para este fundo.`, acao: "Peça ao emissor para aprovar o remetente ou use outra conta." };
    case CODES.RECIPIENT_NOT_APPROVED:
      return { ...base, mensagem: `O destinatário${conta(data)} não está aprovado ou foi revogado.`, acao: "Escolha um destinatário aprovado ou peça ao emissor para aprová-lo." };
    case CODES.JURISDICTION_NOT_ALLOWED:
      return { ...base, mensagem: `A jurisdição do destinatário${BigInt(data) === 0n ? "" : ` (${jurisdicaoNome(data)})`} não é permitida neste fundo.`, acao: "Envie para um destinatário em jurisdição permitida pelo emissor." };
    case CODES.GRACE_PERIOD:
      // `data` é o tempo até o próximo lote liberar; 0 significa que não há lote a liberar (saldo menor que a quantidade).
      if (BigInt(data) === 0n) return { ...base, estado: "pendente", mensagem: "Você não tem cotas liberadas em quantidade suficiente para esta transferência.", acao: "Reduza a quantidade para o seu saldo liberado (a carteira mostra lotes e saldo)." };
      return { ...base, estado: "pendente", mensagem: `As cotas ainda estão em carência. Faltam ${duracao(data)} para liberar o lote.`, acao: "Aguarde o fim da carência ou transfira só as cotas já liberadas." };
    case CODES.CONCENTRATION_LIMIT:
      return { ...base, mensagem: `O destinatário ultrapassaria o limite de concentração. Ele pode receber no máximo ${cotas(data)}.`, acao: `Reduza a quantidade para no máximo ${cotas(data)}. O limite é um percentual das cotas autorizadas do fundo; o emissor pode ajustá-lo no console.` };
    case CODES.FROZEN:
      return { ...base, mensagem: `A conta${conta(data)} está congelada pelo emissor.`, acao: "Peça ao emissor para descongelar a conta." };
    case CODES.PAUSED:
      return { ...base, mensagem: "O fundo está pausado: nenhuma transferência é aceita agora.", acao: "Aguarde o emissor retomar o fundo." };
    case CODES.PRICE_OUT_OF_BAND:
      return { ...base, mensagem: `O preço está fora da faixa permitida${ctx?.bandBps === undefined ? "" : ` de ±${(Number(ctx.bandBps) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`} em torno do NAV${BigInt(data) === 0n ? "" : ` (${formatTusd(BigInt(data))})`}.`, acao: "Ajuste o preço para dentro da faixa." };
    case CODES.ORACLE_STALE:
      return { ...base, estado: "desatualizado", mensagem: `O NAV está desatualizado${BigInt(data) === 0n ? "" : ` (última leitura há ${duracao(data)})`}.`, acao: "Aguarde um novo preço e tente de novo." };
    case CODES.ATTESTATION_EXPIRED:
      return { ...base, estado: "desatualizado", mensagem: `A atestação de lastro expirou${BigInt(data) > 0n ? ` (validade: ${new Date(Number(data) * 1000).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })})` : ""}.`, acao: "Peça ao emissor para renovar a atestação." };
    case CODES.OVER_COLLATERAL:
      return { ...base, mensagem: `A subscrição excede o lastro atestado.${BigInt(data) === 0n ? "" : ` Folga disponível: ${num(data)}.`}`, acao: "Reduza a quantidade ou peça ao emissor para atestar mais lastro." };
    case CODES.OFFER_NOT_OPEN:
      return { ...base, mensagem: "A oferta não está aberta (já foi aceita, cancelada ou liquidada).", acao: "Escolha outra oferta aberta." };
    case CODES.OFFER_EXPIRED:
      return { ...base, estado: "desatualizado", mensagem: "A oferta venceu.", acao: "Crie uma nova oferta." };
    case CODES.INSUFFICIENT_SHARES:
      return { ...base, mensagem: `Saldo de cotas insuficiente (saldo: ${num(data)}).`, acao: "Reduza a quantidade." };
    case CODES.SHARES_ALLOWANCE:
      return { ...base, mensagem: `Sem autorização para mover as cotas (autorização: ${cotas(data)}).`, acao: "Autorize o mercado a mover as cotas e tente de novo." };
    case CODES.INSUFFICIENT_FUNDS:
      return { ...base, mensagem: `Saldo de tUSD insuficiente (saldo: ${formatTusd(BigInt(data))}).`, acao: "Use \"Depositar tUSD\"." };
    case CODES.FUNDS_ALLOWANCE:
      return { ...base, mensagem: `Sem autorização para mover o tUSD (autorização: ${formatTusd(BigInt(data))}).`, acao: "Autorize o mercado a mover o tUSD e tente de novo." };
    case CODES.QUOTE_CHANGED:
      return { ...base, mensagem: `A cotação mudou desde a prévia${BigInt(data) === 0n ? "" : ` (novo preço: ${formatTusd(BigInt(data))})`}.`, acao: "Revise a memória de cálculo e confirme de novo." };
    case CODES.CAPACITY_EXCEEDED:
      return { ...base, mensagem: `A subscrição passa das cotas autorizadas do fundo. ${Number(data) === 1 ? "Resta" : "Restam"} ${cotas(data)}.`, acao: "Reduza a quantidade para no máximo as cotas restantes." };
    case CODES.ORACLE_FALLBACK:
      return { ...base, estado: "pendente", mensagem: "O NAV vem do fallback assinado, não do feed Chainlink.", acao: "Use só se aceitar o NAV assinado pelo emissor." };
    default:
      return { ...base, name: "UNKNOWN", mensagem: `Regra desconhecida (código ${code}).`, acao: "Veja o evento no explorador." };
  }
}

/** Explica erros próprios da interface de ordens do mercado, além de TransferRestricted. */
export function explainMarketError(name: string): string {
  const messages: Record<string, string> = {
    ZeroQuantity: "A quantidade da oferta precisa ser maior que zero.",
    ZeroPrice: "O preço da oferta precisa ser maior que zero.",
    InvalidExpiry: "A validade precisa estar no futuro.",
    UnknownOrder: "A oferta não existe neste mercado.",
    NotMaker: "Somente quem criou a oferta pode cancelá-la.",
    MakerCannotAccept: "Quem criou a oferta não pode aceitá-la.",
    FundNotRegistered: "Este fundo não está registrado no mercado.",
    ShareTransferFailed: "O contrato não conseguiu transferir as cotas.",
    PaymentFailed: "O contrato não conseguiu transferir o pagamento ao vendedor.",
    TreasuryPaymentFailed: "O contrato não conseguiu transferir as taxas à tesouraria.",
    ZeroAddress: "O contrato recebeu um endereço vazio.",
  };
  return messages[name] ?? `O contrato recusou a operação (${name}). Consulte os detalhes da transação.`;
}

/** Linhas da prévia: 5 linhas agrupando os 7 códigos de transferência (decisão do Gate F). */
export const LINHAS_PREVIA = [
  { id: "destinatario", nome: "Remetente e destinatário aprovados", codes: [CODES.SENDER_NOT_APPROVED, CODES.RECIPIENT_NOT_APPROVED] },
  { id: "jurisdicao", nome: "Jurisdição permitida", codes: [CODES.JURISDICTION_NOT_ALLOWED] },
  { id: "carencia", nome: "Carência cumprida", codes: [CODES.GRACE_PERIOD] },
  { id: "concentracao", nome: "Limite de concentração", codes: [CODES.CONCENTRATION_LIMIT] },
  { id: "fundo", nome: "Fundo ativo", codes: [CODES.FROZEN, CODES.PAUSED] },
] as const;

export interface LinhaPrevia {
  id: (typeof LINHAS_PREVIA)[number]["id"];
  nome: string;
  estado: "permitido" | "bloqueado";
  explicacao?: Explanation;
}

/** Monta as 5 linhas a partir da lista de falhas de `FundToken.preview()` (so falhas, nunca aprovacoes). */
export function montarPrevia(falhas: readonly { code: number; data: bigint | number }[]): LinhaPrevia[] {
  return LINHAS_PREVIA.map((l) => {
    const falha = falhas.find((f) => (l.codes as readonly number[]).includes(f.code));
    return falha
      ? { id: l.id, nome: l.nome, estado: "bloqueado" as const, explicacao: explain(falha.code, falha.data) }
      : { id: l.id, nome: l.nome, estado: "permitido" as const };
  });
}
