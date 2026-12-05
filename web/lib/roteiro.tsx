"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RoteiroPainel } from "@/components/RoteiroPainel";
import { applyTourEvent, emptyProgress, normalizeStep, readProgress, readRoteiro, ROTEIRO_STEPS, writeProgress, writeRoteiro, type RoteiroProgress, type TourEvent } from "@/lib/roteiro-core";
import { TOUR_EVENT } from "@/lib/roteiro-eventos";
import { useSession } from "@/lib/session";

export interface RoteiroContextValue {
  active: boolean;
  step: number;
  progress: RoteiroProgress;
  start: () => void;
  enter: (step: number) => void;
  next: () => void;
  previous: () => void;
  skip: () => void;
  minimized: boolean;
  setMinimized: (value: boolean) => void;
}

const Context = createContext<RoteiroContextValue | null>(null);

/** Fora do roteiro, as telas não recebem preenchimento guiado. */
function clearGuided() {
  for (const key of ["d9-guided-route", "d9-guided-recipient", "d9-guided-amount", "d9-guided-fund"]) sessionStorage.removeItem(key);
  writeProgress(sessionStorage, null);
}

export function RoteiroProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const session = useSession();
  const [step, setStep] = useState(1);
  const [active, setActive] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [progress, setProgress] = useState<RoteiroProgress>(() => emptyProgress(1));
  const progressRef = useRef(progress);

  const commit = useCallback((next: RoteiroProgress) => {
    progressRef.current = next;
    setProgress(next);
    writeProgress(sessionStorage, next);
  }, []);

  useEffect(() => {
    const saved = readRoteiro(sessionStorage);
    if (saved === null) return;
    setStep(saved);
    setActive(true);
    const restored = readProgress(sessionStorage, saved);
    progressRef.current = restored;
    setProgress(restored);
  }, []);

  const { setPersona } = session;
  useEffect(() => {
    function onTour(raw: Event) {
      const event = (raw as CustomEvent<TourEvent>).detail;
      const next = applyTourEvent(progressRef.current, event);
      if (next === progressRef.current) return;
      commit(next);
      // A oferta sumiu: quem cria a nova é Helena.
      if (event.name === "market-offer-gone") setPersona("A");
    }
    window.addEventListener(TOUR_EVENT, onTour);
    return () => window.removeEventListener(TOUR_EVENT, onTour);
  }, [commit, setPersona]);

  const enter = useCallback((requested: number) => {
    const nextStep = normalizeStep(requested);
    const detail = ROTEIRO_STEPS[nextStep - 1];
    setStep(nextStep);
    setActive(true);
    setMinimized(false);
    writeRoteiro(sessionStorage, nextStep);
    commit(emptyProgress(nextStep));
    if (detail.recipient) sessionStorage.setItem("d9-guided-recipient", detail.recipient);
    else sessionStorage.removeItem("d9-guided-recipient");
    if (detail.amount) sessionStorage.setItem("d9-guided-amount", detail.amount);
    else sessionStorage.removeItem("d9-guided-amount");
    sessionStorage.setItem("d9-guided-route", detail.route); // só a tela de destino aplica o passo
    if (detail.fund !== undefined) sessionStorage.setItem("d9-guided-fund", String(detail.fund));
    else sessionStorage.removeItem("d9-guided-fund");
    // Passos seguidos na mesma rota não remontam a página: ela escuta este evento para reler o passo.
    window.dispatchEvent(new Event("d9-guided"));
    setPersona(detail.persona);
    router.push(detail.route);
  }, [commit, router, setPersona]);

  const skip = useCallback(() => { setActive(false); setMinimized(false); writeRoteiro(sessionStorage, null); clearGuided(); }, []);
  const start = useCallback(() => enter(1), [enter]);
  const next = useCallback(() => {
    if (step >= ROTEIRO_STEPS.length) { skip(); return; }
    enter(step + 1);
  }, [enter, skip, step]);
  const previous = useCallback(() => enter(Math.max(1, step - 1)), [enter, step]);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !(event.target instanceof Element && event.target.closest("[data-agent-panel]")) && active) setMinimized(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active]);

  const value = useMemo(() => ({ active, step, progress, start, enter, next, previous, skip, minimized, setMinimized }), [active, step, progress, start, enter, next, previous, skip, minimized]);

  return <Context.Provider value={value}>{children}<RoteiroPainel roteiro={value} /></Context.Provider>;
}

export function useRoteiro() {
  const value = useContext(Context);
  if (!value) throw new Error("RoteiroProvider ausente");
  return value;
}

/** Progresso do passo ativo, para a tela que precisa dele; null fora do roteiro. */
export function useTourProgress(): RoteiroProgress | null {
  const value = useContext(Context);
  return value?.active ? value.progress : null;
}
