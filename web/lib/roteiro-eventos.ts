import { readRoteiro, type TourEvent } from "@/lib/roteiro-core";

export const TOUR_EVENT = "d9-tour";

/** Passo ativo do roteiro. As telas capturam no clique, antes de enviar: uma confirmação atrasada não marca outro passo. */
export function tourStep(): number | null {
  try { return readRoteiro(sessionStorage); } catch { return null; }
}

/** Avisa o roteiro do que aconteceu na tela. Fora do roteiro (step null) não faz nada. */
export function reportTour(event: Omit<TourEvent, "step"> & { step: number | null }): void {
  if (event.step === null) return;
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: event }));
}
