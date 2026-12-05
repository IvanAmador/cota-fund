"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Shell } from "@/components/Shell";
import { SeloEstado } from "@/components/ui";
import { PERSONAS, getPersona, personaAddress, type Persona, type PersonaId } from "@/lib/personas";
import { useSession } from "@/lib/session";
import { jurisdicao } from "@/lib/explain";
import { personaStatus } from "@/lib/persona-status";
import { contractAddress, publicClient } from "@/lib/contracts/clients";
import { JurisdictionModuleAbi } from "@/lib/contracts/f5-abi";
import { identity, walletData } from "@/lib/contracts";
import { jurisdictionOf, totalShares } from "@/lib/contracts/identity";
import { issuerRemovalDeps, removalConfirmText, removeInvestor } from "@/lib/remove-investor";
import { useTxLog } from "@/lib/tx-log";
import { TxLinks } from "@/components/TxLinks";
import { useRead } from "@/lib/hooks/useRead";
import { guestId, listGuests, type GuestRecord } from "@/lib/guests";
import { CriarInvestidor } from "@/components/CriarInvestidor";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** Cada cartão lê a SUA persona: antes, uma única leitura (da persona selecionada) era mostrada em todos. */
function CartaoPersona({ persona, selecionada, onEscolher, fund, exclusao }: { persona: Persona; selecionada: boolean; onEscolher: () => void; fund: number; exclusao?: { ocupado: boolean; excluindo: boolean; onExcluir: () => void } }) {
  const data = useRead(async () => {
    const who = personaAddress(persona.id);
    const [i, w] = await Promise.all([identity(who), walletData(fund, who)]);
    const allowed = await publicClient().readContract({ address: contractAddress(`fund${fund}_jurisdiction`), abi: JurisdictionModuleAbi, functionName: "allowed", args: [i.jurisdiction] });
    return { i, w, allowed };
  }, [persona.id, fund]);

  const d = data.data;
  const { estado, rotulo } = d ? personaStatus({ ...d.i, allowed: d.allowed, released: d.w.released, balance: d.w.balance }) : { estado: "pendente" as const, rotulo: "" };

  return (
    <Card role="article" className={`min-w-0 gap-4 rounded-md p-5 shadow-none ${selecionada ? "border-primary" : "border-[var(--border-subtle)]"}`} aria-current={selecionada ? "true" : undefined}>
      <div className="flex items-center gap-3">
        <img className="size-14 shrink-0 rounded-full" src={persona.avatar} alt="" />
        <div>
          <h2 className="text-base font-semibold">{persona.completo}</h2>
        </div>
      </div>
      {data.loading && !d ? (
        <span>Consultando contrato…</span>
      ) : data.error ? (
        <span role="status">Leitura indisponível</span>
      ) : d ? (
        <>
          <SeloEstado estado={estado}>{rotulo}</SeloEstado>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm [&_dt]:text-muted-foreground [&_dd]:text-right [&_dd]:font-mono [&_dd]:tabular-nums">
            <dt>Cotas CBC</dt>
            <dd className="num">{d.w.balance.toString()}</dd>
            <dt>Jurisdição</dt>
            <dd className="num">{jurisdicao(d.i.jurisdiction)}</dd>
          </dl>
        </>
      ) : null}
      <p className="text-sm text-muted-foreground"><b>Testa:</b> {persona.testa}</p>
      <div className="mt-auto flex flex-col gap-2">
        <Button size="lg" variant={selecionada ? "default" : "outline"} className="w-full" onClick={onEscolher}>Escolher {persona.nome}</Button>
        {exclusao && <Button size="lg" variant="ghost" className="w-full text-[var(--perigo)]" type="button" disabled={exclusao.ocupado || !d || d.i.frozen} onClick={exclusao.onExcluir}>{exclusao.excluindo ? "Excluindo…" : "Excluir"}</Button>}
        {exclusao && Boolean(data.error) && <span className="text-xs text-muted-foreground">Recarregue a página para poder excluir.</span>}
        {exclusao && d?.i.frozen && <span className="text-xs text-muted-foreground">Investidor congelado não pode ser excluído.</span>}
      </div>
    </Card>
  );
}

export default function Entrar() {
  const s = useSession();
  const r = useRouter();
  const [selected, set] = useState<PersonaId>(s.persona);
  const [guests, setGuests] = useState<GuestRecord[]>([]);
  const [guestsLoading, setGuestsLoading] = useState(true);
  const [guestsError, setGuestsError] = useState(false);
  useEffect(() => { let active = true; void Promise.all(listGuests().map(async guest => ({ guest, jurisdiction: await jurisdictionOf(guest.address) }))).then(items => { if (active) setGuests(items.filter(item => item.jurisdiction !== 0).map(item => item.guest)); }).catch(() => { if (active) setGuestsError(true); }).finally(() => { if (active) setGuestsLoading(false); }); return () => { active = false; }; }, []);
  const txLog = useTxLog();
  const [excluindo, setExcluindo] = useState("");
  const [erro, setErro] = useState("");
  const [confirmacao, setConfirmacao] = useState("");

  async function excluir(guest: GuestRecord) {
    const id = guestId(guest.address);
    setExcluindo(guest.address); setErro(""); setConfirmacao(""); txLog.clear();
    try {
      if (!window.confirm(removalConfirmText(guest.name, await totalShares(guest.address)))) return;
      await removeInvestor(guest.address, issuerRemovalDeps((hash, status) => txLog.add(`Excluir ${guest.name}`, hash, status)));
      setGuests((current) => current.filter((item) => item.address !== guest.address));
      if (selected === id) set("A");
      if (s.persona === id) s.setPersona("A");
      setConfirmacao(`${guest.name} foi excluído.`);
    } catch (error) {
      if (error instanceof Error && error.message === "Este investidor não está cadastrado.") {
        setGuests((current) => current.filter((item) => item.address !== guest.address));
        if (selected === id) set("A");
        if (s.persona === id) s.setPersona("A");
      }
      setErro(error instanceof Error ? error.message : "Falha ao excluir o investidor.");
    } finally {
      setExcluindo("");
    }
  }
  // A sessão restaura depois da primeira renderização; acompanha-a sem sobrescrever escolhas posteriores.
  useEffect(() => { set(s.persona); }, [s.persona]);
  function escolher(id: PersonaId) { s.setPersona(id); r.push("/carteira"); }

  return (
    <Shell>
      <div>
        <h1 className="text-2xl font-semibold">Quem você quer ser nesta demo?</h1>
      </div>
      <div className="rounded-md border border-[var(--border-subtle)] bg-card p-4 text-sm">
        <p><b>Cada pessoa tem uma situação diferente no contrato.</b> Escolha uma, tente enviar ou vender cotas e troque de pessoa a qualquer momento.</p>
        <span className="mt-2 block text-muted-foreground">Dica: o roteiro guiado começa por Helena (botão “Começar o roteiro guiado” na página inicial).</span>
      </div>
      <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {PERSONAS.map((x) => (
          <CartaoPersona key={x.id} persona={x} fund={0} selecionada={selected === x.id} onEscolher={() => escolher(x.id)} />
        ))}
        {guests.map((guest) => {
          const persona = getPersona(guestId(guest.address));
          return persona ? <CartaoPersona key={guest.address} persona={persona} fund={0} selecionada={selected === persona.id} onEscolher={() => escolher(persona.id)} exclusao={{ ocupado: Boolean(excluindo), excluindo: excluindo === guest.address, onExcluir: () => void excluir(guest) }} /> : null;
        })}
        <Card role="article" className="min-w-0 gap-4 rounded-md border-[var(--border-subtle)] p-5 shadow-none">
          <div className="flex items-center gap-3">
            <img className="size-14 shrink-0 rounded-full" src="/avatars/tomas.svg" alt="" />
            <div>
              <span className="text-sm text-muted-foreground">Emissor</span>
              <h2 className="text-base font-semibold">Tomás Aurora</h2>
            </div>
          </div>
          <p className="text-sm text-muted-foreground"><b>Testa:</b> poderes administrativos do fundo.</p>
          <Button size="lg" variant="outline" className="w-full" asChild><a href="/emissor">Abrir console do emissor</a></Button>
        </Card>
      </div>
      {guestsLoading && <p role="status">Consultando convidados…</p>}
      {guestsError && <p role="alert">Não foi possível consultar os convidados. Recarregue a página para tentar novamente.</p>}
      {confirmacao && <p role="status">{confirmacao}</p>}
      {erro && <p className="text-sm text-perda" role="alert">{erro}</p>}
      <TxLinks entries={txLog.entries} title="Transações da exclusão" />
      <section className="min-w-0 rounded-md border border-dashed border-border bg-card p-5">
        <h2 className="text-lg font-semibold">Criar investidor</h2>
        <p className="mt-2 text-sm text-muted-foreground">A conta de demonstração fica neste navegador. Se os dados do navegador forem apagados, a chave e o acesso à conta serão perdidos.</p>
        <CriarInvestidor onCadastrado={() => { void Promise.all(listGuests().map(async (guest) => ({ guest, jurisdiction: await jurisdictionOf(guest.address) }))).then((items) => setGuests(items.filter((item) => item.jurisdiction !== 0).map((item) => item.guest))).catch(() => setGuestsError(true)); }} onCriado={(id) => { s.setPersona(id); r.push("/carteira"); }} />
      </section>
    </Shell>
  );
}
