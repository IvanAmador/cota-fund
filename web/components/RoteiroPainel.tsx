"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { useAgentContext } from "@/agent/ui/AgentProvider";
import { Button } from "@/components/ui/button";
import { getPersona } from "@/lib/personas";
import { currentAction, ROTEIRO_STEPS } from "@/lib/roteiro-core";
import { reportTour } from "@/lib/roteiro-eventos";
import type { RoteiroContextValue } from "@/lib/roteiro";
import { useSession } from "@/lib/session";

/** Põe o anel no primeiro elemento visível com o `data-tour` pedido e o traz para a tela uma vez. */
function useHighlight(target: string | undefined, step: number, holdUntil: RefObject<number>) {
  useEffect(() => {
    if (!target) return;
    let marked: Element | null = null;
    // Segue o alvo enquanto a página se monta (os dados chegam depois e o empurram); para no primeiro gesto da pessoa.
    let follow = true;
    const release = () => { follow = false; };
    const gestures = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const gesture of gestures) window.addEventListener(gesture, release, { passive: true });
    function mark() {
      const found = [...document.querySelectorAll(`[data-tour="${target}"]`)].find((element) => element.getClientRects().length > 0) ?? null;
      // O React pode recriar o elemento: reaplica o atributo a cada volta.
      if (found !== marked) marked?.removeAttribute("data-tour-active");
      marked = found;
      found?.setAttribute("data-tour-active", "");
      if (!found || !follow || Date.now() < (holdUntil.current ?? 0)) return;
      const box = found.getBoundingClientRect();
      const strip = window.innerWidth < 1280 ? document.querySelector(".roteiro-painel")?.getBoundingClientRect().bottom ?? 0 : 0;
      const tall = box.height > (window.innerHeight - strip) * 0.8;
      const inView = tall ? box.top >= strip - 4 && box.top < window.innerHeight / 2 : box.top >= strip && box.bottom <= window.innerHeight;
      if (inView) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollBy({ top: tall ? box.top - strip - 12 : box.top - (strip + (window.innerHeight - strip - box.height) / 2), behavior: calm ? "auto" : "smooth" });
    }
    mark();
    const timer = window.setInterval(mark, 400);
    return () => {
      window.clearInterval(timer);
      for (const gesture of gestures) window.removeEventListener(gesture, release);
      marked?.removeAttribute("data-tour-active");
    };
  }, [target, step, holdUntil]);
}

/** Mantém o painel abaixo do cabeçalho (tela larga) e informa a altura da faixa (tela estreita). */
function usePosition(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    function update() {
      const header = document.querySelector(".app > header");
      root.style.setProperty("--roteiro-top", `${Math.max(12, (header?.getBoundingClientRect().bottom ?? 0) + 12)}px`);
      const panel = document.querySelector<HTMLElement>(".roteiro-painel");
      root.style.setProperty("--roteiro-h", `${panel?.offsetHeight ?? 0}px`);
    }
    update();
    const timer = window.setInterval(update, 300);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      root.style.removeProperty("--roteiro-top");
      root.style.removeProperty("--roteiro-h");
    };
  }, [active]);
}

export function RoteiroPainel({ roteiro }: { roteiro: RoteiroContextValue }) {
  const router = useRouter();
  const session = useSession();
  const agent = useAgentContext();
  const [expanded, setExpanded] = useState(false);
  const detail = ROTEIRO_STEPS[roteiro.step - 1];
  const progress = roteiro.progress;
  const pending = currentAction(progress);
  const last = roteiro.step === ROTEIRO_STEPS.length;
  const shown = roteiro.active && !roteiro.minimized;
  usePosition(roteiro.active);
  // Enquanto não vence, o anel não puxa a tela: a pessoa está olhando outra coisa (a troca de persona no cabeçalho).
  const holdScroll = useRef(0);
  useHighlight(shown ? pending?.target ?? (pending ? undefined : detail.doneTarget) : undefined, roteiro.step, holdScroll);
  useEffect(() => { setExpanded(false); }, [roteiro.step]);

  const invite = agent.available ? detail.agent : undefined;

  if (!roteiro.active) return null;
  if (roteiro.minimized) return <Button className="roteiro-reabrir" size="lg" variant="outline" type="button" onClick={() => roteiro.setMinimized(false)}>Continuar roteiro · passo {roteiro.step} de {ROTEIRO_STEPS.length}</Button>;

  function switchToRafael() {
    // Sobe até o cabeçalho para mostrar o seletor já em Rafael; depois o anel leva ao botão Aceitar.
    holdScroll.current = Date.now() + 2_500;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    session.setPersona("B");
    reportTour({ step: roteiro.step, name: "persona-switched" });
  }

  return (
    <aside className={`roteiro-painel${expanded ? " aberto" : ""}`} role="dialog" aria-label={`Roteiro, passo ${roteiro.step} de ${ROTEIRO_STEPS.length}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-primary">Passo {roteiro.step} de {ROTEIRO_STEPS.length}</span>
        <div className="flex gap-2">
          <span className="roteiro-expandir"><Button className="min-h-11" variant="ghost" type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Recolher" : "Detalhes"}</Button></span>
          <Button className="min-h-11 min-w-11" variant="outline" type="button" onClick={() => roteiro.setMinimized(true)} aria-label="Minimizar roteiro">−</Button>
        </div>
      </div>
      <h2 className="text-base font-semibold">{detail.title}</h2>
      <div className="roteiro-extra">
        <p className="text-sm leading-relaxed">{detail.text}</p>
        <span className="text-xs text-muted-foreground">Você está como {getPersona(session.persona)?.completo ?? session.persona}</span>
      </div>
      {detail.actions.length > 0 && (
        <ol className="roteiro-passos">
          {detail.actions.map((action) => {
            const done = progress.done.includes(action.id);
            const current = pending?.id === action.id;
            return (
              <li key={action.id} aria-current={current ? "step" : undefined} data-estado={done ? "feita" : current ? "atual" : "proxima"}>
                <span aria-hidden="true">{done ? "✓" : current ? "➜" : "○"}</span>
                <div className="min-w-0 flex-1">
                  <span>{action.label}</span>
                  <span className="sr-only">{done ? " (feita)" : current ? " (agora)" : " (depois)"}</span>
                  {current && action.button === "switch-to-rafael" && <Button className="mt-2 min-h-11 w-full" type="button" onClick={switchToRafael}>Continuar como Rafael</Button>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {detail.hint && pending && <p className="roteiro-extra text-xs text-muted-foreground">{detail.hint}</p>}
      <div role="status" aria-live="polite">
        {progress.message && <p className="text-sm text-perda">{progress.message}</p>}
        {!pending && detail.doneText && <p className="text-sm font-medium">{detail.doneText}</p>}
      </div>
      {invite && <Button className="h-auto min-h-12 w-full whitespace-normal py-2 text-base font-semibold shadow-lg" type="button" onClick={() => { roteiro.skip(); agent.ask(invite.prompt); }}><Sparkles aria-hidden="true" />{invite.label}</Button>}
      {detail.links && (
        <div className="grid grid-cols-2 gap-2 min-[1280px]:grid-cols-1">
          {detail.links.map((link) => <Button key={link.href} className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left" variant="outline" type="button" onClick={() => { roteiro.skip(); router.push(link.href); }}>{link.label} →</Button>)}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11 flex-1" variant={pending || invite ? "outline" : "default"} type="button" onClick={roteiro.next}>{last ? "Concluir" : "Próximo"}</Button>
        {/* O invólucro é quem se esconde na faixa recolhida: as classes do Button vencem o display do CSS. */}
        <div className="roteiro-extra-botoes">
          <Button className="min-h-11" variant="ghost" type="button" onClick={roteiro.previous} disabled={roteiro.step === 1}>Voltar</Button>
          {!last && <Button className="min-h-11" variant="ghost" type="button" onClick={roteiro.skip}>Pular roteiro</Button>}
        </div>
      </div>
    </aside>
  );
}
