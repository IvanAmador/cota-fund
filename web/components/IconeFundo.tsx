"use client";

import { useEffect, useState } from "react";
import { IconeCesta } from "@/components/Icone";
import { carregarCesta, iconesDaCesta } from "@/lib/cestas";
import type { IconKey } from "@/lib/icons";

/** Ícones da cesta de um fundo. Enquanto lê, reserva o espaço; se a leitura falhar, mostra o placeholder. */
export function IconeFundo({ fundo, tamanho = 24 }: { fundo: number; tamanho?: number }) {
  const [lida, setLida] = useState<{ fundo: number; chaves: IconKey[] } | null>(null);
  useEffect(() => {
    if (fundo < 0) return;
    let ativo = true;
    carregarCesta(fundo).then(
      (chaves) => { if (ativo) setLida({ fundo, chaves }); },
      () => { if (ativo) setLida({ fundo, chaves: [] }); },
    );
    return () => { ativo = false; };
  }, [fundo]);
  if (fundo < 0) return null;
  const lembrada = iconesDaCesta(fundo);
  if (lembrada.length) return <IconeCesta chaves={lembrada} tamanho={tamanho} />;
  if (lida?.fundo === fundo) return <IconeCesta chaves={lida.chaves} tamanho={tamanho} />;
  return <span aria-hidden="true" className="inline-block shrink-0 align-middle" style={{ width: tamanho, height: tamanho }} />;
}
