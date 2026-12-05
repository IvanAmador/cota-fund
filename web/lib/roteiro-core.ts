import type { PersonaId } from "@/lib/personas";

/** Quantidade preenchida na tela de transferência: uma cota, o saldo inteiro ou uma cota acima do limite do destinatário. */
export type GuidedAmount = "one" | "all" | "over-limit";

export type TourEventName = "preview-blocked" | "transfer-ok" | "transfer-blocked" | "subscribed" | "market-created" | "persona-switched" | "market-accepted" | "market-offer-gone" | "revoke-done" | "failed";

export interface GuidedOffer { fund: number; id: string }
export interface TourEvent { step: number; name: TourEventName; fund?: number; offer?: GuidedOffer; message?: string }
/** Uma ação do checklist. `on` é o aviso da tela que a conclui; `target` é o `data-tour` destacado. */
export interface RoteiroAction { id: string; label: string; on?: TourEventName; target?: string; button?: "switch-to-rafael" }
export interface RoteiroLink { label: string; href: string }

export interface RoteiroStep {
  title: string;
  text: string;
  persona: PersonaId;
  route: string;
  recipient?: PersonaId;
  amount?: GuidedAmount;
  /** Fundo fixado na tela (índice); sem ele, a transferência usa o primeiro fundo com saldo. */
  fund?: number;
  actions: readonly RoteiroAction[];
  /** Mostrado quando não resta ação no passo. */
  doneText?: string;
  doneTarget?: string;
  hint?: string;
  /** Resultado que não era o da cena: orienta sem concluir a ação. */
  unexpected?: Partial<Record<TourEventName, string>>;
  links?: readonly RoteiroLink[];
  /** Botão em destaque que encerra o roteiro e envia a pergunta ao assistente. */
  agent?: { label: string; prompt: string };
}

/** BTCC: fundo aberto à subscrição no Seed (1.000 cotas autorizadas). */
const BTCC = 2;

const REFUSAL_ACTIONS: readonly RoteiroAction[] = [
  { id: "preview", label: "Veja a regra em vermelho na prévia", on: "preview-blocked", target: "transfer-preview" },
  { id: "force", label: "Clique em Enviar mesmo assim (a recusa fica registrada na rede)", on: "transfer-blocked", target: "transfer-force" },
];
const ACCEPTED = "O contrato aceitou o envio: o estado da demo mudou. Siga para o próximo passo.";

// Cada cena cria a própria situação, para funcionar em qualquer estado da demo pública
// (o Seed já passou da carência há dias e os saldos mudam com o uso).
export const ROTEIRO_STEPS: readonly RoteiroStep[] = [
  {
    title: "Helena envia uma cota a Rafael", persona: "A", route: "/transferir", recipient: "B", amount: "one",
    text: "Transferência válida: as regras aparecem em verde na prévia e o contrato confirma o envio. A cota chega a Rafael com a data de aquisição original, já liberada.",
    actions: [{ id: "send", label: "Clique em Enviar", on: "transfer-ok", target: "transfer-send" }],
    doneText: "Transferência confirmada na rede.",
  },
  {
    title: "Rafael subscreve uma cota de BTCC", persona: "B", route: "/subscrever", amount: "one", fund: BTCC,
    text: "Subscrever é comprar cotas novas direto do fundo, ao NAV. A cota emitida entra num lote novo, que fica 3 minutos em carência.",
    actions: [{ id: "subscribe", label: "Clique em Subscrever", on: "subscribed", target: "subscribe" }],
    hint: "Sem tUSD? Clique antes em Depositar tUSD.",
    doneText: "Cota emitida. A carência de 3 minutos começou.",
  },
  {
    title: "Rafael tenta transferir a cota nova", persona: "B", route: "/transferir", recipient: "A", amount: "all", fund: BTCC,
    text: "A carência acompanha o lote: transferências preservam a data de aquisição, então só uma subscrição recente fica bloqueada. Enviar todas as cotas BTCC inclui a cota nova.",
    actions: REFUSAL_ACTIONS, doneText: "Recusada pelo contrato: carência.",
    unexpected: { "transfer-ok": "A carência já passou. Volte ao passo 2 e subscreva de novo." },
  },
  {
    title: "Helena tenta enviar a Carlos", persona: "A", route: "/transferir", recipient: "D", amount: "one",
    text: "Carlos Whitfield está numa jurisdição não permitida pelo fundo: a prévia e o contrato recusam o envio.",
    actions: REFUSAL_ACTIONS, doneText: "Recusada pelo contrato: jurisdição.",
    unexpected: { "transfer-ok": ACCEPTED },
  },
  {
    title: "Helena tenta passar do limite de Inês", persona: "A", route: "/transferir", recipient: "E", amount: "over-limit",
    text: "A quantidade já vem calculada para deixar Inês Carvalho uma cota acima do limite por carteira.",
    actions: REFUSAL_ACTIONS, doneText: "Recusada pelo contrato: concentração.",
    unexpected: { "transfer-ok": ACCEPTED },
  },
  {
    title: "Negociação no mercado", persona: "A", route: "/mercado", amount: "one",
    text: "Helena vende uma cota e Rafael compra. O contrato calcula taxas e total na liquidação.",
    actions: [
      { id: "create", label: "Clique em Criar oferta (já preenchida)", on: "market-created", target: "market-create" },
      { id: "switch", label: "Continue como Rafael", on: "persona-switched", button: "switch-to-rafael" },
      { id: "accept", label: "Clique em Aceitar na oferta destacada", on: "market-accepted", target: "market-accept" },
    ],
    doneText: "Liquidado. Confira a memória de cálculo: NAV, faixa, spread e quem paga.", doneTarget: "market-calc",
  },
  {
    title: "Revogação entre oferta e aceite", persona: "A", route: "/burlar",
    text: "O emissor revoga o comprador no meio do negócio: o mercado registra SettlementRefused e mantém os saldos. No fim, a aprovação é restaurada e a oferta cancelada automaticamente.",
    actions: [{ id: "revoke", label: "Clique em Tentar fluxo guiado e aguarde as transações", on: "revoke-done", target: "revoke" }],
    doneText: "Liquidação recusada e saldos intactos.",
  },
  {
    title: "Helena tenta enviar a Beatriz", persona: "A", route: "/transferir", recipient: "C", amount: "one",
    text: "A aprovação de Beatriz está revogada: a prévia e o contrato recusam o envio.",
    actions: REFUSAL_ACTIONS, doneText: "Recusada pelo contrato: destinatário não aprovado.",
    unexpected: { "transfer-ok": ACCEPTED },
  },
  {
    title: "Confira as evidências", persona: "A", route: "/evidencias",
    text: "A linha do tempo reúne transferências, bloqueios e liquidações registrados na rede, com links do Basescan.",
    actions: [], doneText: "Abra um link para ver a prova na rede.", doneTarget: "evidence-list",
  },
  {
    title: "Fim da apresentação. Agora é com você", persona: "A", route: "/evidencias",
    text: "Crie um fundo ou um investidor, congele ou revogue uma carteira, negocie cotas. O assistente (Ctrl+K) ajuda no caminho.",
    actions: [],
    agent: { label: "Perguntar ao assistente", prompt: "O que posso testar nesta demo agora? Sugira os próximos passos." },
    links: [
      { label: "Ver carteira", href: "/carteira" },
      { label: "Criar um fundo", href: "/emissor#funds" },
      { label: "Congelar ou revogar uma carteira", href: "/emissor#investors" },
      { label: "Criar um investidor", href: "/entrar#investor-name" },
      { label: "Negociar no mercado", href: "/mercado" },
    ],
  },
];

export interface RoteiroProgress { step: number; done: string[]; message: string; offer?: GuidedOffer }

export function emptyProgress(step: number): RoteiroProgress { return { step, done: [], message: "" }; }

export function currentAction(progress: RoteiroProgress): RoteiroAction | undefined {
  return ROTEIRO_STEPS[progress.step - 1]?.actions.find((action) => !progress.done.includes(action.id));
}

/** Aplica o aviso de uma tela. Devolve o mesmo objeto quando o aviso não muda nada. */
export function applyTourEvent(progress: RoteiroProgress, event: TourEvent): RoteiroProgress {
  const detail = ROTEIRO_STEPS[progress.step - 1];
  if (!detail || event.step !== progress.step) return progress;
  if (event.name === "failed") return { ...progress, message: event.message ?? "A ação não foi concluída." };
  if (event.name === "market-offer-gone") {
    if (!progress.offer || progress.done.includes("accept")) return progress;
    return { ...emptyProgress(progress.step), message: `A oferta #${progress.offer.id} não está mais aberta. Crie outra.` };
  }
  const unexpected = detail.unexpected?.[event.name];
  if (unexpected) return currentAction(progress) ? { ...progress, message: unexpected } : progress;
  if (detail.fund !== undefined && event.fund !== undefined && event.fund !== detail.fund) return progress;
  const index = detail.actions.findIndex((action) => action.on === event.name);
  if (index < 0 || progress.done.includes(detail.actions[index].id)) return progress;
  return { ...progress, done: detail.actions.slice(0, index + 1).map((action) => action.id), message: "", ...(event.offer ? { offer: event.offer } : {}) };
}

const PROGRESS_KEY = "d9-roteiro-progress";

/** Ações feitas são um prefixo das ações do passo; o passo do mercado, depois de criar, tem uma oferta válida. */
function isConsistent(progress: RoteiroProgress): boolean {
  const actions = ROTEIRO_STEPS[progress.step - 1]?.actions ?? [];
  if (!progress.done.every((id, index) => actions[index]?.id === id)) return false;
  const offer = progress.offer;
  if (offer === undefined) return !progress.done.includes("create");
  return Number.isInteger(offer?.fund) && offer.fund >= 0 && typeof offer.id === "string" && /^\d+$/.test(offer.id);
}

/** A leitura que está na tela é a da cena pedida? useRead conserva dados anteriores e respostas atrasadas. */
export function isCurrentPreview(requested: string, received: string | undefined): boolean {
  return requested === received;
}

/** Desfecho do passo da revogação, avisado depois da limpeza: sem aprovação restaurada o passo não termina. */
export function revokeEvent(step: number, refused: boolean, restored: boolean, outcome: string): TourEvent {
  if (!refused) return { step, name: "failed", message: outcome };
  if (!restored) return { step, name: "failed", message: "A recusa foi registrada, mas a aprovação do comprador não voltou. No console do Emissor, use “Aprovar de novo” para o comprador." };
  return { step, name: "revoke-done" };
}

export function readProgress(storage: Pick<Storage, "getItem">, step: number): RoteiroProgress {
  try {
    const saved = JSON.parse(storage.getItem(PROGRESS_KEY) ?? "null") as RoteiroProgress | null;
    if (saved?.step !== step || !Array.isArray(saved.done) || typeof saved.message !== "string") return emptyProgress(step);
    return isConsistent(saved) ? saved : emptyProgress(step);
  } catch { return emptyProgress(step); }
}

export function writeProgress(storage: Pick<Storage, "setItem" | "removeItem">, progress: RoteiroProgress | null): void {
  if (progress === null) storage.removeItem(PROGRESS_KEY);
  else storage.setItem(PROGRESS_KEY, JSON.stringify(progress));
}

export function guidedQuantity(mode: GuidedAmount, data: { senderBalance: bigint; recipientBalance?: bigint; authorizedShares?: bigint; maxBps?: number }): bigint {
  if (mode === "all") return data.senderBalance > 0n ? data.senderBalance : 1n;
  if (mode === "over-limit" && data.recipientBalance !== undefined && data.authorizedShares !== undefined && data.maxBps !== undefined) {
    const limit = data.authorizedShares * BigInt(data.maxBps) / 10_000n;
    const over = limit - data.recipientBalance + 1n;
    return over > 0n ? over : 1n;
  }
  return 1n;
}

export function nextStep(step: number): number { return Math.min(ROTEIRO_STEPS.length, Math.max(1, step + 1)); }
export function previousStep(step: number): number { return Math.max(1, Math.min(ROTEIRO_STEPS.length, step - 1)); }
export function normalizeStep(step: unknown): number { return typeof step === "number" && Number.isInteger(step) ? Math.max(1, Math.min(ROTEIRO_STEPS.length, step)) : 1; }

export function readRoteiro(storage: Pick<Storage, "getItem">): number | null {
  const value = storage.getItem("d9-roteiro");
  if (!value) return null;
  try { return normalizeStep(JSON.parse(value)); } catch { return 1; }
}

export function writeRoteiro(storage: Pick<Storage, "setItem" | "removeItem">, step: number | null): void {
  if (step === null) storage.removeItem("d9-roteiro");
  else storage.setItem("d9-roteiro", JSON.stringify(normalizeStep(step)));
}
