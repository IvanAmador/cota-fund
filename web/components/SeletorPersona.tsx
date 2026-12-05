"use client";

import Link from "next/link";
import { useState } from "react";
import { PERSONAS, getPersona } from "@/lib/personas";
import { guestId, listGuests, type GuestRecord } from "@/lib/guests";
import { useSession } from "@/lib/session";
import { reportTour, tourStep } from "@/lib/roteiro-eventos";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export function SeletorPersona() {
  const session = useSession();
  const persona = getPersona(session.persona) ?? PERSONAS[0];
  const [guests, setGuests] = useState<GuestRecord[]>([]);
  return <Sheet onOpenChange={(open) => { if (open) setGuests(listGuests()); }}>
    <SheetTrigger asChild><button type="button" aria-label="Trocar de usuário" className="flex min-h-11 min-w-0 items-center gap-2 rounded border border-[var(--border)] px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"><img src={persona.avatar} alt="" className="size-7 shrink-0 rounded-full" /><span className="hidden truncate text-xs font-semibold sm:block sm:max-w-36">{persona.completo}</span></button></SheetTrigger>
    <SheetContent className="overflow-y-auto"><SheetHeader><SheetTitle>Trocar de usuário</SheetTitle></SheetHeader><div className="flex flex-col gap-1 px-4">
      {[...PERSONAS, ...guests.map(g => getPersona(guestId(g.address))).filter((p): p is NonNullable<typeof p> => !!p)].map(p => <SheetClose asChild key={p.id}><button type="button" className="flex min-h-11 items-center gap-3 rounded px-2 text-left hover:bg-accent" aria-current={p.id === session.persona ? "true" : undefined} onClick={() => { session.setPersona(p.id); if (p.id === "B") reportTour({ step: tourStep(), name: "persona-switched" }); }}><img src={p.avatar} alt="" className="size-8 rounded-full" /><span>{p.completo}</span></button></SheetClose>)}
      <SheetClose asChild><Link href="/entrar" className="mt-3 inline-flex min-h-11 items-center underline">Gerenciar em /entrar</Link></SheetClose>
    </div></SheetContent>
  </Sheet>;
}
