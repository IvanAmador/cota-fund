"use client";

import { useState } from "react";

export function TermoNav() {
  const [aberto, setAberto] = useState(false);
  return <><button type="button" aria-expanded={aberto} aria-controls="nota-nav" onClick={() => setAberto(value => !value)} className="min-h-11 cursor-pointer underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" translate="no">NAV</button>{aberto && <span id="nota-nav" className="mt-2 block rounded bg-accent px-3 py-2 text-foreground">NAV é o valor de cada cota, calculado a partir dos ativos do fundo. Se ele estiver desatualizado, a negociação é bloqueada.</span>}</>;
}
