"use client";

import { useState } from "react";
import { cestaVisivel, ICONS, type IconKey } from "@/lib/icons";

export function Icone({ chave, tamanho = 20, decorativo = true, className = "" }: { chave: IconKey; tamanho?: number; decorativo?: boolean; className?: string }) {
  const [falhou, setFalhou] = useState<IconKey | null>(null);
  const icone = ICONS[falhou === chave ? "placeholder" : chave];
  return <img src={icone.src} alt={decorativo ? "" : ICONS[chave].nome} width={tamanho} height={tamanho} style={{ width: tamanho, height: tamanho }} className={`inline-block shrink-0 object-contain align-middle ${icone.redondo ? "rounded-full" : ""} ${className}`} onError={() => setFalhou(chave)} />;
}

export function IconeCesta({ chaves, tamanho = 24 }: { chaves: readonly IconKey[]; tamanho?: number }) {
  const { chaves: visiveis, resto } = cestaVisivel(chaves);
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center align-middle">
    {visiveis.map((chave, posicao) => <span key={`${chave}-${posicao}`} className="inline-flex rounded-full bg-[var(--surface-raised)] p-0.5" style={{ marginLeft: posicao ? -tamanho / 3 : 0 }}><Icone chave={chave} tamanho={tamanho} /></span>)}
    {resto > 0 && <span className="ml-1 text-xs text-[var(--ink-muted)]">+{resto}</span>}
  </span>;
}
