"use client";

import { useState } from "react";
import type { GuestPersonaId } from "@/lib/personas";
import { createGuest, guestId, removeGuest } from "@/lib/guests";
import { onboardMessage } from "@/lib/onboard-message";
import { useTxLog, isTxHash } from "@/lib/tx-log";
import { TxLinks } from "@/components/TxLinks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function CriarInvestidor({ onCriado, onCadastrado }: { onCriado: (id: GuestPersonaId) => void; onCadastrado?: () => void }) {
  const [name, setName] = useState("");
  const [jurisdiction, setJurisdiction] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const txLog = useTxLog();
  const [created, setCreated] = useState<GuestPersonaId | null>(null);

  function showTxs(labeled: unknown) {
    if (!Array.isArray(labeled)) return;
    for (const item of labeled) {
      if (item && typeof item === "object" && "hash" in item && "label" in item && isTxHash(item.hash) && typeof item.label === "string") txLog.add(item.label, item.hash, "status" in item && (item.status === "pending" || item.status === "reverted") ? item.status : "success");
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    txLog.clear();

    let address: `0x${string}` | undefined;
    let status = 0;
    let body: { error?: string } = {};
    let labeled: unknown;
    try {
      const { record } = createGuest(name.trim(), jurisdiction);
      address = record.address;
      const response = await fetch("/api/onboard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: record.address, name: record.name, jurisdiction: record.jurisdiction }),
      });
      status = response.status;
      if (status === 0) throw new Error("rede");
      try {
        const parsed: unknown = await response.json();
        if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") body = { error: parsed.error };
        if (parsed && typeof parsed === "object" && "labeledTxs" in parsed) labeled = parsed.labeledTxs;
      } catch { /* A resposta sem JSON recebe a mensagem padrão do status. */ }
      showTxs(labeled);
      if (!response.ok) throw new Error("Onboarding recusado.");
      setCreated(guestId(record.address));
      onCadastrado?.();
    } catch {
      showTxs(labeled);
      // Só remove quando a recusa é definitiva (antes de qualquer aprovação); em 502 ou falha de rede a conta pode existir.
      const definitive = status === 400 || status === 409 || status === 429 || status === 503;
      if (address && definitive) removeGuest(address);
      setError(status === 400 && !body.error ? "Informe um nome de até 32 caracteres." : onboardMessage(status, body));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mt-4 flex min-w-0 flex-col gap-4" onSubmit={(event) => void submit(event)} aria-busy={busy}>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="investor-name">Nome</Label>
          <Input className="h-11" id="investor-name" value={name} maxLength={32} required onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="investor-jurisdiction">Jurisdição</Label>
          <select className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]" id="investor-jurisdiction" value={jurisdiction} onChange={(event) => setJurisdiction(Number(event.target.value) as 1 | 2)}>
            <option value={1}>1 · Brasil (BR)</option>
            <option value={2}>2 · Portugal (PT)</option>
          </select>
        </div>
      </div>
      {error && <p className="text-sm text-perda" role="alert">{error}</p>}
      <TxLinks entries={txLog.entries} title="Transações do cadastro" />
      {created && <p role="status">Investidor criado com sucesso.</p>}
      {created && <div><Button size="lg" type="button" onClick={() => onCriado(created)}>Continuar para a carteira</Button></div>}
      <div hidden={Boolean(created)}>
        <Button size="lg" type="submit" disabled={busy || !name.trim()}>{busy ? "Criando investidor…" : "Criar investidor"}</Button>
      </div>
    </form>
  );
}
