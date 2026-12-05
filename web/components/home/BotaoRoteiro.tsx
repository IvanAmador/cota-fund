"use client";

import { Button } from "@/components/ui/button";
import { useRoteiro } from "@/lib/roteiro";

export function BotaoRoteiro() {
  const roteiro = useRoteiro();
  return <Button size="lg" className="max-w-full whitespace-normal" type="button" onClick={roteiro.start}>Começar o roteiro guiado</Button>;
}
